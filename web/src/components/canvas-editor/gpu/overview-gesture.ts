import type { NodePositionChange, XYPosition } from "@xyflow/react";
import type { FlowNode } from "@/types";
import type { OverviewItem, OverviewRect, OverviewScene } from "./overview-scene";

/** GPU 绘制的暂存手势，不写入图谱或撤销历史。 */
export type OverviewGesture =
  | { type: "move"; ids: ReadonlySet<string>; delta: XYPosition }
  | { type: "marquee"; rect: OverviewRect };

export function overviewDragIds(nodes: FlowNode[], pressedId: string) {
  const pressed = nodes.find((node) => node.id === pressedId);
  const selected = new Set(
    pressed?.selected
      ? nodes.filter((node) => node.selected && !node.hidden).map((node) => node.id)
      : [pressedId],
  );
  for (const node of nodes) {
    if (node.parentId && selected.has(node.parentId)) selected.delete(node.id);
  }
  return selected;
}

/** 只有选中的根节点产生位置变更，组内成员随父节点一起移动。 */
export function overviewMoveChanges(
  nodes: FlowNode[],
  ids: ReadonlySet<string>,
  delta: XYPosition,
): NodePositionChange[] {
  if (delta.x === 0 && delta.y === 0) return [];
  return nodes.flatMap((node) =>
    ids.has(node.id) && !node.hidden
      ? [
          {
            id: node.id,
            type: "position",
            position: { x: node.position.x + delta.x, y: node.position.y + delta.y },
            dragging: false,
          } satisfies NodePositionChange,
        ]
      : [],
  );
}

export function overviewMarqueeIds(scene: OverviewScene, rect: OverviewRect) {
  const overlaps = ({ x, y, width, height }: OverviewItem) =>
    x < rect.x + rect.width &&
    x + width > rect.x &&
    y < rect.y + rect.height &&
    y + height > rect.y;
  const contains = ({ x, y, width, height }: OverviewItem) =>
    x >= rect.x &&
    x + width <= rect.x + rect.width &&
    y >= rect.y &&
    y + height <= rect.y + rect.height;
  return new Set(
    [...scene.cards.filter(overlaps), ...scene.groups.filter(contains)].map((item) => item.id),
  );
}

/** 静止的连线保留原几何，同动的连线和节点一起平移，只重画跨两层的线。 */
export function splitOverviewScene(scene: OverviewScene, ids: ReadonlySet<string>) {
  const isMoving = (item: OverviewItem) =>
    ids.has(item.id) || !!(item.parentId && ids.has(item.parentId));
  const still: OverviewScene = {
    cards: scene.cards.filter((card) => !isMoving(card)),
    groups: scene.groups.filter((group) => !isMoving(group)),
    lines: [],
  };
  const moving: OverviewScene = {
    cards: scene.cards.filter(isMoving),
    groups: scene.groups.filter(isMoving),
    lines: [],
  };
  const crossing: { line: OverviewScene["lines"][number]; movingSource: boolean }[] = [];
  for (const line of scene.lines) {
    const movingSource = isMoving(line.source);
    const movingTarget = isMoving(line.target);
    if (movingSource && movingTarget) moving.lines.push(line);
    else if (movingSource || movingTarget) crossing.push({ line, movingSource });
    else still.lines.push(line);
  }
  return { still, moving, crossing };
}
