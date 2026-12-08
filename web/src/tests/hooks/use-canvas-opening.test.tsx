import { expect, spyOn, test } from "bun:test";
import { StrictMode, useState } from "react";

import { useCanvasOpening } from "@/hooks/use-canvas-opening";
import type { CanvasLockStatus } from "@/hooks/use-canvas-lock";
import { installDom } from "@/tests/helpers/dom";
import service from "@/utils/requests/service";

test("画布在 StrictMode 下可打开，切走再回来不会卡在加载中", async () => {
  const dom = await installDom();
  const get = spyOn(service, "get").mockImplementation(async (url) => ({
    id: url.split("/").at(-1),
    title: "已打开画布",
    revision: 1,
  }));

  function Workbench() {
    const [canvasId, setCanvasId] = useState("a");
    const status: CanvasLockStatus = canvasId === "a" ? "waiting" : "checking";
    const { opened } = useCanvasOpening(canvasId, status);
    return (
      <>
        <button onClick={() => setCanvasId(canvasId === "a" ? "b" : "a")}>切换画布</button>
        <output>{opened?.canvas.id ?? "加载中"}</output>
      </>
    );
  }

  const view = await dom.mount(
    <StrictMode>
      <Workbench />
    </StrictMode>,
  );
  const display = view.container.querySelector("output");
  const toggle = view.container.querySelector("button");
  try {
    expect(display?.textContent).toBe("a");
    await dom.click(toggle);
    expect(display?.textContent).toBe("加载中");
    await dom.click(toggle);
    expect(display?.textContent).toBe("a");
  } finally {
    await view.unmount();
    get.mockRestore();
    dom.restore();
  }
});
