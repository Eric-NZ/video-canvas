import { ReactFlowProvider } from "@xyflow/react";
import { useEffect, useMemo } from "react";
import { Link, Navigate, useParams } from "react-router";

import { CanvasEditor } from "@/components/canvas-editor/canvas-editor";
import { CanvasSessionEnded } from "@/components/canvas-workbench/canvas-session-ended";
import { Button } from "@/components/ui/button";
import {
  useCanvasCollaboration,
  useCanvasCollaborationSnapshot,
  type CanvasCollaborationSnapshot,
} from "@/hooks/use-canvas-collaboration";
import { canvasPageTitle } from "@/utils/page-title";
import { CanvasRoomPresence } from "@/utils/ws/canvas-presence";

import { buildAddNodeItems } from "@/components/canvas-workbench/add-node-items";
import { CollaborationWorkbench, personalPath, sharedPath } from "./collaboration-workbench";
import { useEditableCanvasShortcuts } from "./editable-canvas-workbench";

const noLegacyConflict = () => undefined;

export default function CollaborationPage() {
  const { id } = useParams();
  return id ? <OpenCollaboration key={id} id={id} /> : null;
}

function OpenCollaboration({ id }: { id: string }) {
  const { snapshot, error, retry } = useCanvasCollaborationSnapshot(id);
  if (snapshot) return <CollaborativeWorkspace key={snapshot.epoch} snapshot={snapshot} />;
  return (
    <main className="grid h-svh place-content-center justify-items-center gap-3 px-4 text-center">
      <p role="status">
        {error === "access"
          ? "协作画布不可访问或已关闭。"
          : error === "network"
            ? "暂时无法打开画布。"
            : "正在连接协作画布…"}
      </p>
      {error === "network" && <Button onClick={retry}>重新连接</Button>}
      {error && (
        <Link className="text-sm underline underline-offset-4" to={sharedPath}>
          返回画布列表
        </Link>
      )}
    </main>
  );
}

function CollaborativeWorkspace({ snapshot }: { snapshot: CanvasCollaborationSnapshot }) {
  const shortcuts = useEditableCanvasShortcuts();
  const collaboration = useCanvasCollaboration(snapshot);
  const { role, terminalSession, graph, workbench } = collaboration;
  const termination = terminalSession?.state.termination;
  const presence = useMemo(
    () => new CanvasRoomPresence(snapshot.canvas.id, snapshot.epoch),
    [snapshot.canvas.id, snapshot.epoch],
  );
  const view = useMemo(
    () => ({
      onLocalViewChange: presence.stopFollowing,
      isFollowing: () => presence.getFollowing() !== null,
    }),
    [presence],
  );
  useEffect(() => {
    if (termination || !workbench)
      document.title = canvasPageTitle(role ? graph.title : "画布不可访问");
  }, [graph.title, role, termination, workbench]);
  if (role === "viewer") return <Navigate replace to={`/canvas/${snapshot.canvas.id}/reader`} />;
  if (termination) {
    const owner = snapshot.role === "owner";
    const canvasPath = `/canvas/${encodeURIComponent(snapshot.canvas.id)}`;
    return (
      <CanvasSessionEnded
        termination={termination}
        back={{ to: owner ? personalPath : sharedPath, label: "返回画布列表" }}
        reopen={{
          to: owner ? canvasPath : `${canvasPath}/reader`,
          label: owner ? "重新打开画布" : "继续查看画布",
        }}
      />
    );
  }
  if (!workbench) return null;
  return (
    <ReactFlowProvider>
      <CanvasEditor
        canvas={snapshot.canvas}
        graphAdapter={graph}
        view={view}
        recovery={null}
        menuItems={buildAddNodeItems}
        onConflict={noLegacyConflict}
        onOpenShortcuts={shortcuts.openShortcuts}
        sessionHost={
          <CollaborationWorkbench
            connection={workbench}
            presence={presence}
            shortcuts={shortcuts}
          />
        }
      />
    </ReactFlowProvider>
  );
}
