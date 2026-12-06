import { expect, test } from "bun:test";
import {
  Position,
  ReactFlow,
  ReactFlowProvider,
  useStoreApi,
  type Edge,
  type Node,
} from "@xyflow/react";
import { useLayoutEffect } from "react";
import { installDom } from "@/tests/helpers/dom";

test("近景裁切保留视口边缘的节点和连线，继续平移后回收离得远的元素", async () => {
  const dom = await installDom();
  const nodes: Node[] = [310, 360, 680].map((x, i) => ({
    id: String(i),
    position: { x, y: 80 },
    measured: { width: 40, height: 32 },
    handles: [
      { type: "source", position: Position.Right, x: 40, y: 16 },
      { type: "target", position: Position.Left, x: 0, y: 16 },
    ],
    data: { label: String(i) },
  }));
  const edges: Edge[] = [{ id: "near-edge", source: "0", target: "1" }];
  let store: ReturnType<typeof useStoreApi> | undefined;
  function CaptureStore() {
    const flowStore = useStoreApi();
    useLayoutEffect(() => {
      store = flowStore;
    }, [flowStore]);
    return null;
  }
  const { container, unmount } = await dom.mount(
    <ReactFlowProvider initialWidth={320} initialHeight={240} initialNodes={nodes}>
      <CaptureStore />
      <ReactFlow
        width={320}
        height={240}
        defaultNodes={nodes}
        defaultEdges={edges}
        onlyRenderVisibleElements
      />
    </ReactFlowProvider>,
  );
  try {
    await dom.act(() => store!.setState({ width: 320, height: 240 }));
    const readNode = (id: string) => container.querySelector(`[data-testid="rf__node-${id}"]`);
    const readEdge = () => container.querySelector('[data-testid="rf__edge-near-edge"]');
    const nearNode = readNode("0");
    const nearEdge = readEdge();
    expect(nearNode).not.toBeNull();
    expect(nearEdge).not.toBeNull();
    await dom.act(() => store!.setState({ transform: [40, 0, 1] }));
    expect(readNode("0") === nearNode).toBe(true);
    expect(readEdge() === nearEdge).toBe(true);
    expect(readNode("2")).toBeNull();
    await dom.act(() => store!.setState({ transform: [320, 0, 1] }));
    expect(readNode("0")).toBeNull();
    expect(readEdge()).toBeNull();
  } finally {
    await unmount();
    dom.restore();
  }
});
