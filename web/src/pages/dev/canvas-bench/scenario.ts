import type { Viewport } from "@xyflow/react";
import { DEFAULT_NODE_ASPECT, nodeFrameSize } from "@/utils/canvas/node-frame";

/** 基准画布的宽高，单位为画布坐标。 */
type Size = {
  /** 宽度。 */
  width: number;
  /** 高度。 */
  height: number;
};

/** 场景中的节点、组或视口边界。 */
type Rect = Size & {
  /** 左边界。 */
  x: number;
  /** 上边界。 */
  y: number;
};

/** 两种渲染方式共用的节点数据。 */
type Card = Rect & {
  /** 节点标识。 */
  id: string;
  /** 节点标题。 */
  label: string;
  /** 复用的合成缩略图序号。 */
  thumbnail?: number;
};

/** 两种渲染方式共用的合成画布。 */
export type BenchmarkScene = {
  /** 素材节点。 */
  cards: Card[];
  /** 组框。 */
  groups: (Rect & { id: string })[];
  /** 从左向右的有向连线。 */
  lines: { source: Card; target: Card }[];
  /** 整图包围盒。 */
  bounds: Rect;
};

/** 固定的平移与缩放路径。 */
export type BenchmarkMotion = "平移" | "缩放" | "近景拖动";

export const THUMBNAIL_WIDTH = 96;
export const THUMBNAIL_HEIGHT = 54;
export const THUMBNAIL_COUNT = 24;

/** 生成可复用的场景。不同后端按同一份节点位置、连线和缩略图编号绘制。 */
export function createBenchmarkScene(count: number): BenchmarkScene {
  const frame = nodeFrameSize(DEFAULT_NODE_ASPECT);
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const stepX = frame.width + 132;
  const stepY = frame.height + 142;
  const cards = Array.from({ length: count }, (_, index): Card => ({
    ...frame,
    id: `n-${index}`,
    label: `镜头 ${index + 1}`,
    x: (index % columns) * stepX,
    y: Math.floor(index / columns) * stepY,
    thumbnail: index % 4 === 0 ? Math.floor(index / 4) % THUMBNAIL_COUNT : undefined,
  }));
  const lines = cards.flatMap((source, index) => {
    const targets: Card[] = [];
    if ((index + 1) % columns !== 0 && cards[index + 1]) targets.push(cards[index + 1]);
    if (index % 7 === 0 && cards[index + columns + 1]) targets.push(cards[index + columns + 1]);
    return targets.map((target) => ({ source, target }));
  });
  const groups: BenchmarkScene["groups"] = [];
  for (let row = 0; row < rows - 1; row += 4) {
    for (let column = 0; column < columns - 2; column += 5) {
      groups.push({
        id: `g-${row}-${column}`,
        x: column * stepX - 36,
        y: row * stepY - 70,
        width: 2 * stepX + frame.width + 72,
        height: stepY + frame.height + 106,
      });
    }
  }
  return {
    cards,
    groups,
    lines,
    bounds: { x: -36, y: -70, width: columns * stepX, height: rows * stepY },
  };
}

/** 单节点近景使用画布外侧的一张卡片。其余图谱仍交给真实编辑器处理。 */
export function isolatedCard(scene: BenchmarkScene) {
  const card = scene.cards[0];
  return { ...card, x: scene.bounds.x - Math.max(scene.bounds.width, 10000) };
}

/** 近景始终用 100% 缩放，并留出上下左右的拖动空间。 */
export function nearViewport(card: Rect, size: Size): Viewport {
  return {
    x: (size.width - card.width) / 2 - card.x,
    y: (size.height - card.height) / 2 - card.y,
    zoom: 1,
  };
}

/** 保持整图基准的起点和终点相同，居中缩放与等速平移使用固定范围。 */
export function benchmarkViewport(
  bounds: Rect,
  size: Size,
  motion: BenchmarkMotion,
  progress: number,
): Viewport {
  const fit = Math.min(size.width / bounds.width, size.height / bounds.height) * 0.85;
  const amount = Math.sin(Math.PI * Math.min(1, Math.max(0, progress))) ** 2;
  const zoom = fit * (motion === "缩放" ? 1 + amount * 3 : 1);
  const pan = motion === "平移" ? amount : 0;
  return {
    x: size.width / 2 - (bounds.x + bounds.width / 2) * zoom - pan * size.width * 0.21,
    y: size.height / 2 - (bounds.y + bounds.height / 2) * zoom + pan * size.height * 0.14,
    zoom,
  };
}

/** 用 requestAnimationFrame 时间戳衡量整条路径。漏刷按当前屏幕刷新周期估算。 */
export function summarizeFrames(timestamps: number[], refreshMs: number) {
  const intervals = timestamps.slice(1).map((value, index) => value - timestamps[index]);
  if (!intervals.length) return null;
  const sorted = [...intervals].sort((a, b) => a - b);
  return {
    intervals: intervals.length,
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    longFrames: intervals.filter((interval) => interval >= 50).length,
    missedFrames: intervals.reduce(
      (sum, interval) => sum + Math.max(0, Math.round(interval / refreshMs) - 1),
      0,
    ),
  };
}
