import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";
import type { MemoryRouter as MemoryRouterType } from "react-router";

import type { CanvasImportDialog as CanvasImportDialogType } from "@/pages/drama/workspace/canvas-import-dialog";
import type { DramaWorkspaceContext as DramaWorkspaceContextType } from "@/pages/drama/workspace/context";
import type { DramaWorkspace } from "@/pages/drama/workspace/use-workspace";
import { installDom, type DomEnv } from "@/tests/helpers/dom";
import service from "@/utils/requests/service";

let dom: DomEnv;
let CanvasImportDialog: typeof CanvasImportDialogType;
let DramaWorkspaceContext: typeof DramaWorkspaceContextType;
let MemoryRouter: typeof MemoryRouterType;

beforeAll(async () => {
  dom = await installDom();
  ({ CanvasImportDialog } = await import("@/pages/drama/workspace/canvas-import-dialog"));
  ({ DramaWorkspaceContext } = await import("@/pages/drama/workspace/context"));
  ({ MemoryRouter } = await import("react-router"));
});
afterAll(() => dom?.restore());

test("从纯图标入口打开转换弹窗，默认名称随导入范围变化", async () => {
  const history = spyOn(service, "get").mockResolvedValue([]);
  const workspace = {
    drama: {
      id: "drama-1",
      title: "试播短剧",
      episodes: [
        { no: 1, title: "开场" },
        { no: 35, title: "尾声" },
      ],
    },
    save: "saved",
  } as unknown as DramaWorkspace;
  const mounted = await dom.mount(
    <MemoryRouter>
      <DramaWorkspaceContext.Provider value={workspace}>
        <CanvasImportDialog />
      </DramaWorkspaceContext.Provider>
    </MemoryRouter>,
  );
  try {
    const trigger = mounted.container.querySelector('button[aria-label="转到画布"]');
    expect(trigger?.querySelector("svg")).not.toBeNull();
    expect(trigger?.textContent).toBe("");
    await dom.click(trigger);
    expect(dom.win.document.querySelector('[role="dialog"]')?.textContent).toContain(
      "从短剧创建独立画布",
    );
    expect(history).toHaveBeenCalledWith("/dramas/drama-1/canvas-imports");
    const title = dom.win.document.querySelector<HTMLInputElement>("#drama-import-title");
    const scopeButton = (label: string) =>
      Array.from(dom.win.document.querySelectorAll('[role="dialog"] button')).find(
        (button) => button.textContent?.trim() === label,
      );
    expect(title?.value).toBe("试播短剧 · 全剧");
    await dom.click(scopeButton("第 35 集"));
    expect(title?.value).toBe("试播短剧 · 第 35 集");
    await dom.click(scopeButton("第 1 集"));
    expect(title?.value).toBe("试播短剧 · 选集");
    await dom.click(scopeButton("整部短剧 · 默认"));
    expect(title?.value).toBe("试播短剧 · 全剧");
    await dom.type(title, "交付剪辑版");
    await dom.click(scopeButton("第 35 集"));
    expect(title?.value).toBe("交付剪辑版");
  } finally {
    await mounted.unmount();
    history.mockRestore();
  }
});
