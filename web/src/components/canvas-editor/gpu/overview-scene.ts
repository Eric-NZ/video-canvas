import type { XYPosition } from "@xyflow/react";
import type { CanvasEdge, FlowNode } from "@/types";
import { GROUP_MIN, isGroupNode } from "@/utils/canvas/group";
import { variantUrl } from "@/utils/canvas/media-lod";
import { nodeFrameSize, resolveNodeAspect, sharedParamAspect } from "@/utils/canvas/node-frame";
import { CANVAS_MIN_ZOOM } from "../viewport";

/** GPU 预览支持的图形后端。 */
export type GpuBackend = "webgl2" | "webgpu";

/** URL 可以切换 WebGPU 或显式使用 DOM。 */
export function resolveOverviewBackend(value: string | null): GpuBackend | undefined {
  if (value === "dom") return undefined;
  return value === "webgpu" ? "webgpu" : "webgl2";
}

/** 使用略高的退出阈值，避免在 20% 附近反复切换渲染层。 */
export function nextOverviewDetail(inOverview: boolean, zoom: number): boolean {
  return zoom < (inOverview ? 0.22 : 0.2);
}

/** 画布世界坐标中的矩形。 */
export type OverviewRect = XYPosition & {
  /** 宽度。 */
  width: number;
  /** 高度。 */
  height: number;
};

/** 远景中的节点或组框。 */
export type OverviewItem = OverviewRect & {
  /** 图谱 ID。 */
  id: string;
  /** 所属组，组框本身没有父节点。 */
  parentId?: string;
  /** 当前是否选中。 */
  selected?: boolean;
};

/** 远景显示的普通节点。 */
export type OverviewCard = OverviewItem & {
  /** 封面地址或基准图。 */
  preview?: string | HTMLCanvasElement;
};

/** 独立于 React Flow 的渲染输入。 */
export type OverviewScene = {
  /** 普通节点。 */
  cards: OverviewCard[];
  /** 组框。 */
  groups: OverviewItem[];
  /** 连接的节点矩形。 */
  lines: { source: OverviewItem; target: OverviewItem }[];
};

export function createOverviewScene(nodes: FlowNode[], edges: CanvasEdge[]): OverviewScene {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const rectangles = new Map<string, OverviewItem>();
  const cards: OverviewCard[] = [];
  const groups: OverviewItem[] = [];

  for (const node of nodes) {
    if (node.hidden) continue;
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    const position = {
      x: node.position.x + (parent?.position.x ?? 0),
      y: node.position.y + (parent?.position.y ?? 0),
    };
    const fallback = isGroupNode(node)
      ? GROUP_MIN
      : nodeFrameSize(
          resolveNodeAspect({
            measured: null,
            declared: node.data.mediaAspect,
            selected: sharedParamAspect(node.data),
            mediaType: node.data.mediaType,
          }),
        );
    const rect = {
      id: node.id,
      parentId: node.parentId,
      selected: node.selected,
      ...position,
      width: node.measured?.width || node.width || fallback.width,
      height: node.measured?.height || node.height || fallback.height,
    };
    rectangles.set(node.id, rect);
    if (isGroupNode(node)) {
      groups.push(rect);
      continue;
    }
    const { src, mediaType, kind } = node.data;
    const cover =
      src && mediaType !== "audio" && kind !== "audio"
        ? variantUrl(src, mediaType === "video" || kind === "video" ? "poster" : "thumb")
        : undefined;
    cards.push({
      ...rect,
      preview: cover?.hasVariant ? cover.url : undefined,
    });
  }

  const lines = edges.flatMap((edge) => {
    const source = rectangles.get(edge.source);
    const target = rectangles.get(edge.target);
    return source && target && !edge.hidden ? [{ source, target }] : [];
  });
  return { cards, groups, lines };
}

export function hitOverviewCard(scene: OverviewScene, point: XYPosition) {
  return scene.cards.findLast((item) => containsPoint(item, point));
}

export function hitOverviewItem(scene: OverviewScene, point: XYPosition) {
  return (
    hitOverviewCard(scene, point) ?? scene.groups.findLast((item) => containsPoint(item, point))
  );
}

function containsPoint({ x, y, width, height }: OverviewRect, point: XYPosition) {
  return point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height;
}

/** 留出一圈平移空间，并允许分散的大画布一次看全。 */
export function overviewMinimumZoom(
  bounds: Pick<OverviewRect, "width" | "height">,
  pane: Pick<OverviewRect, "width" | "height">,
) {
  if (pane.width <= 0 || pane.height <= 0 || bounds.width <= 0 || bounds.height <= 0)
    return CANVAS_MIN_ZOOM;
  return Math.max(
    0.0001,
    Math.min(
      CANVAS_MIN_ZOOM,
      (pane.width / bounds.width) * 0.8,
      (pane.height / bounds.height) * 0.8,
    ),
  );
}

export function projectOverviewNodes(nodes: FlowNode[]): FlowNode[] {
  return nodes.map((node) => (node.hidden ? node : { ...node, hidden: true }));
}

export function restoreOverviewHidden<T extends { hidden?: boolean }>(node: T, previous?: T): T {
  if (previous?.hidden !== undefined) return { ...node, hidden: previous.hidden };
  const restored = { ...node };
  delete restored.hidden;
  return restored;
}
