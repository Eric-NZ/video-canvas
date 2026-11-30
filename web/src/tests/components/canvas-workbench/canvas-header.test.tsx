import { expect, mock, test } from "bun:test";

import { CanvasHeader } from "@/components/canvas-workbench/canvas-header";
import {
  CanvasSessionProvider,
  createCanvasCapabilities,
  type CanvasSession,
} from "@/components/canvas-workbench/canvas-session";
import { createTerminatedCanvasSession } from "@/hooks/canvas-session-factories";
import { installDom } from "@/tests/helpers/dom";

test("公共同步状态仅在会话有权处理冲突时打开冲突面板", async () => {
  const dom = await installDom();
  const open = mock(() => {});
  const retrySync = mock(async () => true);
  const base = createTerminatedCanvasSession({ mode: "collaboration-editor", reason: "revoked" });
  const session: CanvasSession = {
    ...base,
    state: {
      ...base.state,
      ended: false,
      termination: undefined,
      saveStatus: "conflict",
      capabilities: createCanvasCapabilities(["edit-graph", "resolve-conflicts"]),
    },
    commands: { ...base.commands, retrySync },
    conflicts: { open, drafts: [], resolve: () => {}, undoResult: null, dismissUndo: () => {} },
  };
  try {
    const view = await dom.mount(
      <>
        <CanvasSessionProvider value={session}>
          <CanvasHeader syncing />
        </CanvasSessionProvider>
        <CanvasSessionProvider
          value={{
            ...session,
            state: { ...session.state, capabilities: createCanvasCapabilities(["edit-graph"]) },
          }}
        >
          <CanvasHeader syncing />
        </CanvasSessionProvider>
      </>,
    );
    try {
      const actions = view.container.querySelectorAll<HTMLButtonElement>(
        'button[aria-label="处理协作冲突"]',
      );
      expect(actions).toHaveLength(1);
      expect(actions[0].disabled).toBe(false);
      await dom.click(actions[0]);
      expect(open).toHaveBeenCalledTimes(1);
      expect(retrySync).not.toHaveBeenCalled();
    } finally {
      await view.unmount();
    }
  } finally {
    dom.restore();
  }
});
