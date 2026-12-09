import { expect, spyOn, test } from "bun:test";
import { ReactFlowProvider } from "@xyflow/react";
import { useState } from "react";

import { installDom } from "@/tests/helpers/dom";
import { CanvasIdContext } from "@/utils/canvas/canvas-id";
import service from "@/utils/requests/service";

test("切换画布时关闭旧下载弹窗，只恢复目标画布的任务", async () => {
  const dom = await installDom();
  const { SelectionToolbar } = await import("@/components/canvas-editor/selection-toolbar");
  const get = spyOn(service, "get").mockImplementation(async (url) => ({
    request_key: url.includes("canvas-a") ? "job-a" : "job-b",
    state: "ready",
    total: 1,
    processed: 1,
    included: [],
    failed: [],
    message: url.includes("canvas-a") ? "画布甲的任务" : "画布乙的任务",
  }));
  function Workbench() {
    const [canvasId, setCanvasId] = useState("canvas-a");
    return (
      <CanvasIdContext.Provider value={canvasId}>
        <button onClick={() => setCanvasId("canvas-b")}>切换画布</button>
        <SelectionToolbar onFanOut={() => {}} onGroup={() => {}} />
      </CanvasIdContext.Provider>
    );
  }
  const { container, unmount } = await dom.mount(
    <ReactFlowProvider>
      <Workbench />
    </ReactFlowProvider>,
  );
  const button = (text: string) =>
    [...container.querySelectorAll("button")].find(
      (element) => element.textContent?.trim() === text,
    );
  const dialog = () => dom.win.document.querySelector('[role="dialog"]');
  try {
    await dom.click(button("下载任务"));
    expect(dialog()?.textContent).toContain("画布甲的任务");
    await dom.click(button("切换画布"));
    expect(dialog()?.textContent).toBeUndefined();
    await dom.click(button("下载任务"));
    expect(dialog()?.textContent).toContain("画布乙的任务");
    expect(get.mock.calls.map(([url]) => url)).toEqual([
      "/canvas/canvas-a/media-archives",
      "/canvas/canvas-b/media-archives",
    ]);
  } finally {
    await unmount();
    get.mockRestore();
    dom.restore();
  }
});
