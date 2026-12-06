import { expect, test } from "bun:test";
import {
  benchmarkViewport,
  createBenchmarkScene,
  isolatedCard,
  nearViewport,
  summarizeFrames,
} from "@/pages/dev/canvas-bench/scenario";

test.each([200, 1000, 2000])("%i 节点的场景固定，组和连线引用有效", (count) => {
  const scene = createBenchmarkScene(count);
  expect(scene).toEqual(createBenchmarkScene(count));
  expect(scene.cards).toHaveLength(count);
  expect(scene.groups.length).toBeGreaterThan(0);
  const ids = new Set(scene.cards.map((card) => card.id));
  expect(scene.lines.every(({ source, target }) => ids.has(source.id) && ids.has(target.id))).toBe(
    true,
  );
  expect(scene.cards.some(({ thumbnail }) => thumbnail !== undefined)).toBe(true);
});

test("两种节点规模的近景保持同样的单节点画面", () => {
  const size = { width: 2560, height: 1440 };
  for (const count of [200, 2000]) {
    const scene = createBenchmarkScene(count);
    const target = isolatedCard(scene);
    const view = nearViewport(target, size);
    expect(view.zoom).toBe(1);
    expect(target.x + view.x + target.width / 2).toBe(size.width / 2);
    expect(scene.bounds.x + view.x).toBeGreaterThan(size.width);
  }
});

test("2000 节点场景能缩到一屏，测试路径回到起点", () => {
  const scene = createBenchmarkScene(2000);
  const size = { width: 1440, height: 900 };
  const first = benchmarkViewport(scene.bounds, size, "缩放", 0);
  expect(first.x + scene.bounds.width * first.zoom).toBeLessThan(size.width);
  expect(first.y + scene.bounds.height * first.zoom).toBeLessThan(size.height);
  expect(benchmarkViewport(scene.bounds, size, "缩放", 0.5).zoom).toBeGreaterThan(first.zoom);
  expect(benchmarkViewport(scene.bounds, size, "缩放", 1)).toEqual(first);
  expect(benchmarkViewport(scene.bounds, size, "平移", 0.25).zoom).toBe(first.zoom);
});

test("测量按帧间隔统计 p95、长帧和估算漏刷次数", () => {
  expect(summarizeFrames([0, 16, 33, 83, 183], 1000 / 60)).toMatchObject({
    intervals: 4,
    p95: 100,
    longFrames: 2,
    missedFrames: 7,
  });
  expect(summarizeFrames([], 1000 / 60)).toBeNull();
});
