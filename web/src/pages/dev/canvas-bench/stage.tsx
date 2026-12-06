import { lazy, Suspense, useEffect, useMemo } from "react";
import { ReactFlowProvider, useReactFlow, useStore, useStoreApi } from "@xyflow/react";
import type { CanvasDetailDto } from "@/api/canvas/type";
import { CanvasEditor } from "@/components/canvas-editor/canvas-editor";
import { CanvasFlowSurface, CanvasWorkspace } from "@/components/canvas-editor/canvas-workspace";
import { createReadOnlyGraphAdapter } from "@/components/canvas-editor/graph-adapter";
import { NodeExtensionsProvider } from "@/components/canvas-editor/extensions";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { CanvasEdge, FlowNode } from "@/types";
import { serializeGraph } from "@/utils/canvas/canvas-persistence";
import { CanvasReadOnlyProvider, SharedCanvasProvider } from "@/utils/canvas/read-only";
import { benchmarkFlow } from "./fixtures";
import type { GpuBackend } from "@/components/canvas-editor/gpu/overview-scene";
import {
  benchmarkViewport,
  isolatedCard,
  nearViewport,
  summarizeFrames,
  type BenchmarkMotion,
  type BenchmarkScene,
} from "./scenario";

const GpuLayer = lazy(() => import("@/components/canvas-editor/gpu/gpu-layer"));
const READ_ONLY_EXTENSIONS = { readOnly: true };
const emptyNodes: FlowNode[] = [];
const emptyEdges: CanvasEdge[] = [];
const noop = () => {};
const menuItems = () => [];
const DURATION_MS = 4000;

/** 实际渲染路径，代码执行页之外也可以使用普通的视口裁剪。 */
export type BenchmarkRenderer = "dom" | "dom-cull" | GpuBackend;

/** 本轮结果，GPU 内存仅统计封面纹理的像素数据。 */
export type BenchmarkResult = NonNullable<ReturnType<typeof summarizeFrames>> & {
  /** 空闲采样估算的显示刷新率。 */
  hz: number;
  /** 执行后最后一帧仍挂载的真实节点外壳。 */
  mounted: number;
};

/** 每次切换图谱、动作或后端时替换该舞台，保证视口可复位。 */
type StageProps = {
  /** 对比用场景。 */
  scene: BenchmarkScene;
  /** 共享的低分辨率封面。 */
  thumbnails: HTMLCanvasElement[];
  /** 当前绘制方式。 */
  renderer: BenchmarkRenderer;
  /** 固定的互动路径。 */
  motion: BenchmarkMotion;
  /** 正在运行的采样批次。 */
  running: boolean;
  /** GPU 首帧是否就绪，DOM 可直接使用。 */
  ready: boolean;
  /** 接收一轮统计。 */
  onResult: (result: BenchmarkResult | null) => void;
  /** GPU 就绪及纹理的估算显存。 */
  onGpuReady: (bytes: number) => void;
  /** GPU 或测试运行失败。 */
  onError: (message: string) => void;
};

function ScenarioDriver({ scene, motion, running, ready, onResult, onError }: StageProps) {
  const store = useStoreApi<FlowNode, CanvasEdge>();
  const { setViewport } = useReactFlow<FlowNode, CanvasEdge>();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const initialized = useStore((state) => Boolean(state.panZoom));
  const near = motion === "近景拖动";
  const card = useMemo(() => isolatedCard(scene), [scene]);
  const size = useMemo(() => ({ width, height }), [width, height]);
  const initialViewport = useMemo(
    () => (near ? nearViewport(card, size) : benchmarkViewport(scene.bounds, size, motion, 0)),
    [card, motion, near, scene.bounds, size],
  );

  useEffect(() => {
    if (initialized && width > 0 && height > 0) void setViewport(initialViewport);
  }, [height, initialViewport, initialized, setViewport, width]);

  useEffect(() => {
    if (!running || !ready || !initialized || width <= 0 || height <= 0) return;
    let frame = 0;
    let started = 0;
    let moved = false;
    const warmup: number[] = [];
    const timestamps: number[] = [];
    const changePosition = (progress: number, dragging: boolean) => {
      const distance = Math.sin(Math.PI * progress) ** 2;
      store.getState().onNodesChange?.([
        {
          id: card.id,
          type: "position",
          position: { x: card.x + distance * 120, y: card.y + distance * 36 },
          dragging,
        },
      ]);
    };
    const tick = (time: number) => {
      if (warmup.length < 16) {
        warmup.push(time);
        frame = requestAnimationFrame(tick);
        return;
      }
      if (!started) started = time;
      timestamps.push(time);
      const progress = Math.min(1, (time - started) / DURATION_MS);
      if (progress < 1) {
        if (near) {
          changePosition(progress, true);
          moved = true;
        } else {
          void setViewport(benchmarkViewport(scene.bounds, size, motion, progress));
        }
        frame = requestAnimationFrame(tick);
        return;
      }
      const mounted = store.getState().domNode?.querySelectorAll(".react-flow__node").length ?? 0;
      const intervals = warmup.slice(1).map((value, index) => value - warmup[index]);
      const refreshMs =
        intervals.sort((a, b) => a - b)[Math.floor(intervals.length / 2)] || 1000 / 60;
      const result = summarizeFrames(timestamps, refreshMs);
      onResult(result && { ...result, hz: Math.round(1000 / refreshMs), mounted });
    };
    function interrupted() {
      if (document.hidden) onError("测试期间页面切到后台，请保持当前标签页可见后重跑");
    }
    void setViewport(initialViewport);
    frame = requestAnimationFrame(tick);
    document.addEventListener("visibilitychange", interrupted);
    return () => {
      document.removeEventListener("visibilitychange", interrupted);
      cancelAnimationFrame(frame);
      if (moved) changePosition(0, false);
    };
  }, [
    card,
    height,
    initialViewport,
    initialized,
    motion,
    near,
    onError,
    onResult,
    ready,
    running,
    scene.bounds,
    setViewport,
    size,
    store,
    width,
  ]);
  return null;
}

function NearStage({ scene, thumbnails, renderer }: StageProps) {
  const canvas = useMemo(() => {
    const card = isolatedCard(scene);
    const moved = { ...scene, cards: [card, ...scene.cards.slice(1)] };
    const { nodes, edges } = benchmarkFlow(moved, thumbnails);
    return {
      id: "canvas-benchmark",
      title: "画布性能基准",
      createdAt: "",
      updatedAt: "",
      version: 1,
      description: null,
      graph: serializeGraph(nodes, edges, { x: 0, y: 0, zoom: 1 }),
    } satisfies CanvasDetailDto;
  }, [scene, thumbnails]);
  const graphAdapter = useMemo(
    () => ({
      ...createReadOnlyGraphAdapter(canvas.graph, canvas.version),
      policy: "local-only" as const,
      supportsLocalHistory: true,
      virtualizeLargeGraph: renderer === "dom-cull",
    }),
    [canvas, renderer],
  );
  return (
    <CanvasEditor
      canvas={canvas}
      graphAdapter={graphAdapter}
      recovery={null}
      onConflict={noop}
      menuItems={menuItems}
      containerClassName="size-full"
    />
  );
}

export function BenchmarkStage(props: StageProps) {
  const { motion, renderer, scene, thumbnails, onGpuReady, onError } = props;
  const gpu = renderer === "webgl2" || renderer === "webgpu";
  const gpuScene = useMemo(
    () => ({
      ...scene,
      cards: scene.cards.map((card) => ({
        ...card,
        preview: card.thumbnail === undefined ? undefined : thumbnails[card.thumbnail],
      })),
    }),
    [scene, thumbnails],
  );
  const flow = useMemo(
    () => (!gpu && motion !== "近景拖动" ? benchmarkFlow(scene, thumbnails) : null),
    [gpu, motion, scene, thumbnails],
  );

  return (
    <ReactFlowProvider>
      {motion === "近景拖动" ? (
        <NearStage {...props} />
      ) : (
        <CanvasReadOnlyProvider value>
          <SharedCanvasProvider value>
            <NodeExtensionsProvider value={READ_ONLY_EXTENSIONS}>
              <TooltipProvider>
                <CanvasWorkspace containerClassName="size-full">
                  <CanvasFlowSurface
                    minimap={false}
                    nodes={flow?.nodes ?? emptyNodes}
                    edges={flow?.edges ?? emptyEdges}
                    onlyRenderVisibleElements={renderer === "dom-cull"}
                    minZoom={0.002}
                    panOnDrag
                    nodesDraggable={false}
                    nodesConnectable={false}
                    elementsSelectable={false}
                    disableKeyboardA11y
                    deleteKeyCode={null}
                  />
                  {gpu && (
                    <Suspense>
                      <GpuLayer
                        backend={renderer}
                        scene={gpuScene}
                        onReady={onGpuReady}
                        onError={onError}
                      />
                    </Suspense>
                  )}
                </CanvasWorkspace>
              </TooltipProvider>
            </NodeExtensionsProvider>
          </SharedCanvasProvider>
        </CanvasReadOnlyProvider>
      )}
      <ScenarioDriver {...props} />
    </ReactFlowProvider>
  );
}
