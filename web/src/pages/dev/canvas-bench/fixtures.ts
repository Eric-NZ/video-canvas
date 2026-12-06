import { ANIMATED_EDGE_OPTIONS } from "@/constants/canvas";
import type { CanvasEdge, FlowNode } from "@/types";
import { GROUP_Z_INDEX } from "@/utils/canvas/group";
import {
  THUMBNAIL_COUNT,
  THUMBNAIL_HEIGHT,
  THUMBNAIL_WIDTH,
  type BenchmarkScene,
} from "./scenario";

/** 合成的低分辨率封面。DOM 和 GPU 使用同一批图像内容。 */
export function createBenchmarkThumbnails() {
  return Array.from({ length: THUMBNAIL_COUNT }, (_, index) => {
    const canvas = document.createElement("canvas");
    canvas.width = THUMBNAIL_WIDTH;
    canvas.height = THUMBNAIL_HEIGHT;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("无法创建合成缩略图");
    const hue = (index * 137.508) % 360;
    const sky = context.createLinearGradient(0, 0, 0, canvas.height);
    sky.addColorStop(0, `oklch(42% 0.13 ${hue})`);
    sky.addColorStop(1, `oklch(68% 0.11 ${hue + 28})`);
    context.fillStyle = sky;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = `oklch(84% 0.08 ${hue + 36})`;
    context.beginPath();
    context.arc(18 + (index % 6) * 12, 15, 7, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = `oklch(34% 0.1 ${hue + 22})`;
    context.beginPath();
    context.moveTo(0, canvas.height);
    context.lineTo(28, 23 + (index % 4) * 2);
    context.lineTo(51, 40);
    context.lineTo(76, 22);
    context.lineTo(canvas.width, canvas.height);
    context.fill();
    return canvas;
  });
}

/** 同一场景在 React Flow 的只读投影，使用项目现有节点及连线组件。 */
export function benchmarkFlow(scene: BenchmarkScene, thumbnails: HTMLCanvasElement[]) {
  const sources = thumbnails.map((canvas) => canvas.toDataURL());
  const nodes: FlowNode[] = [
    ...scene.groups.map(({ id, x, y, width, height }, index): FlowNode => ({
      id,
      type: "group",
      position: { x, y },
      width,
      height,
      zIndex: GROUP_Z_INDEX,
      data: { label: `分组 ${index + 1}` },
    })),
    ...scene.cards.map(({ id, x, y, width, height, label, thumbnail }): FlowNode => ({
      id,
      type: "canvas",
      position: { x, y },
      width,
      height,
      data: {
        kind: "image",
        label,
        ...(thumbnail === undefined ? {} : { src: sources[thumbnail], mediaType: "image" }),
      },
    })),
  ];
  const edges: CanvasEdge[] = scene.lines.map(({ source, target }) => ({
    ...ANIMATED_EDGE_OPTIONS,
    id: `${source.id}-${target.id}`,
    source: source.id,
    target: target.id,
  }));
  return { nodes, edges };
}
