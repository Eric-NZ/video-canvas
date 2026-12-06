import { expect, test } from "bun:test";
import type { CanvasEdge, FlowNode } from "@/types";
import {
  overviewDragIds,
  overviewMoveChanges,
  splitOverviewScene,
  overviewMarqueeIds,
} from "@/components/canvas-editor/gpu/overview-gesture";
import {
  createOverviewScene,
  hitOverviewCard,
  nextOverviewDetail,
  overviewMinimumZoom,
  projectOverviewNodes,
  resolveOverviewBackend,
  restoreOverviewHidden,
} from "@/components/canvas-editor/gpu/overview-scene";

const group: FlowNode = {
  id: "g",
  type: "group",
  position: { x: 1000, y: 500 },
  width: 800,
  height: 600,
  data: { label: "组" },
};
const card: FlowNode = {
  id: "n",
  type: "canvas",
  parentId: group.id,
  position: { x: 60, y: 70 },
  width: 400,
  height: 200,
  selected: true,
  data: { kind: "image", label: "镜头", src: "/files/frame.png", mediaType: "image" },
};

test("远景使用组内节点的世界坐标，双击命中卡片并沿用现有缩略图", () => {
  const scene = createOverviewScene([group, card], []);
  expect(scene.cards[0]).toMatchObject({
    id: "n",
    x: 1060,
    y: 570,
    selected: true,
    preview: "/files/frame.png?v=thumb",
  });
  expect(hitOverviewCard(scene, { x: 1120, y: 620 })?.id).toBe("n");
  expect(hitOverviewCard(scene, { x: 1040, y: 520 })).toBeUndefined();
  expect(
    overviewMinimumZoom({ width: 160000, height: 80000 }, { width: 1440, height: 900 }),
  ).toBeLessThan(0.01);
});

test("个人大画布默认选择 WebGL2，也可指定 WebGPU 或 DOM", () => {
  expect(resolveOverviewBackend(null)).toBe("webgl2");
  expect(resolveOverviewBackend("webgpu")).toBe("webgpu");
  expect(resolveOverviewBackend("dom")).toBeUndefined();
});

test("低于 20% 进入 GPU 远景，放大到 22% 回近景", () => {
  expect(nextOverviewDetail(false, 0.2)).toBe(false);
  expect(nextOverviewDetail(false, 0.199)).toBe(true);
  expect(nextOverviewDetail(false, 0.21)).toBe(false);
  expect(nextOverviewDetail(true, 0.21)).toBe(true);
  expect(nextOverviewDetail(true, 0.22)).toBe(false);
});

test("远景仅隐藏渲染投影，节点替换会恢复自身的 hidden 属性", () => {
  const original = [group, { ...card, hidden: false }];
  const projected = projectOverviewNodes(original);
  expect(projected.every((node) => node.hidden)).toBe(true);
  expect(original[0].hidden).toBeUndefined();
  expect(restoreOverviewHidden({ ...projected[0], selected: true }, original[0])).toEqual({
    ...group,
    selected: true,
  });
  expect(restoreOverviewHidden(projected[1], original[1]).hidden).toBe(false);
});

test("远景拖组选中的组和成员时，只提交组的相对位置，画面同时移动成员", () => {
  const selected = { ...group, selected: true };
  const target = {
    ...card,
    id: "target",
    parentId: undefined,
    position: { x: 0, y: 0 },
    selected: false,
  };
  const nodes = [selected, card, target];
  const edges: CanvasEdge[] = [{ id: "edge", source: card.id, target: target.id }];
  const ids = overviewDragIds(nodes, group.id);
  expect([...ids]).toEqual([group.id]);
  expect(overviewMoveChanges(nodes, ids, { x: 40, y: -10 })).toEqual([
    { id: group.id, type: "position", position: { x: 1040, y: 490 }, dragging: false },
  ]);
  const split = splitOverviewScene(createOverviewScene(nodes, edges), ids);
  expect(split.moving.cards.map(({ id }) => id)).toEqual([card.id]);
  expect(split.still.cards.map(({ id }) => id)).toEqual([target.id]);
  expect(split.crossing).toHaveLength(1);
});

test("远景框选和多选拖动使用世界坐标，拖回起点时无需提交", () => {
  const target = {
    ...card,
    id: "target",
    parentId: undefined,
    position: { x: 0, y: 0 },
    selected: true,
  };
  const nodes = [group, card, target];
  expect(
    overviewMarqueeIds(createOverviewScene(nodes, []), { x: 1, y: 1, width: 1500, height: 650 }),
  ).toEqual(new Set([card.id, target.id]));
  const ids = overviewDragIds(nodes, card.id);
  expect([...ids]).toEqual([card.id, target.id]);
  expect(overviewMoveChanges(nodes, ids, { x: 0, y: 0 })).toEqual([]);
  expect(overviewMoveChanges(nodes, ids, { x: 120, y: 0 })).toHaveLength(2);
});

test("远端先移动节点后，远景松手仍从本次手势的起点计算落点", () => {
  const before = new Map([[card.id, { position: card.position, parentId: group.id }]]);
  const ids = new Set([card.id]);
  const remote = { ...card, position: { x: 700, y: 800 } };
  expect(overviewMoveChanges([remote], ids, { x: 20, y: 30 }, before)[0]?.position).toEqual({
    x: 80,
    y: 100,
  });
  expect(overviewMoveChanges([], ids, { x: 20, y: 30 }, before)).toEqual([]);
  expect(
    overviewMoveChanges([{ ...remote, parentId: undefined }], ids, { x: 20, y: 30 }, before),
  ).toEqual([]);
  const scene = createOverviewScene([group, remote], []);
  const anchored = splitOverviewScene(scene, ids, new Map([[card.id, { x: 1060, y: 570 }]]));
  expect(anchored.moving.cards[0]).toMatchObject({ x: 1060, y: 570 });
});
