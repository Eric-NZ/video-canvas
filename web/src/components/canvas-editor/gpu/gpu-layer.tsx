import { useEffect, useRef } from "react";
import { useStoreApi } from "@xyflow/react";
import {
  Application,
  Container,
  Graphics,
  Sprite,
  Texture,
  WebGLRenderer,
  WebGPURenderer,
} from "pixi.js";
import type { CanvasEdge, FlowNode } from "@/types";
import type { GpuBackend, OverviewCard, OverviewScene } from "./overview-scene";
import { splitOverviewScene, type OverviewGesture } from "./overview-gesture";
import type { OverviewGestureStore } from "./use-overview-gesture";

const MAX_COVERS = 64;
const COVER_WIDTH = 96;
const COVER_HEIGHT = 54;
type Cover = string | HTMLCanvasElement;

/** PixiJS 颜色使用 sRGB，先解析画布主题的 CSS 色值。 */
function themeColor(element: HTMLElement, token: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d")!;
  context.fillStyle = getComputedStyle(element).getPropertyValue(token).trim();
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return r * 65536 + g * 256 + b;
}

function drawEdge(
  graphics: Graphics,
  { source, target }: OverviewScene["lines"][number],
  sourceX = 0,
  sourceY = 0,
  targetX = 0,
  targetY = 0,
) {
  const fromX = source.x + source.width + sourceX;
  const fromY = source.y + source.height / 2 + sourceY;
  const toX = target.x + targetX;
  const toY = target.y + target.height / 2 + targetY;
  const control = (toX - fromX) * 0.5;
  graphics.moveTo(fromX, fromY).bezierCurveTo(fromX + control, fromY, toX - control, toY, toX, toY);
}

function geometry(scene: OverviewScene, host: HTMLElement) {
  const border = themeColor(host, "--foreground");
  const groupLayer = new Graphics();
  for (const rect of scene.groups)
    groupLayer.roundRect(rect.x, rect.y, rect.width, rect.height, 24);
  groupLayer.fill({ color: border, alpha: 0.07 }).stroke({ color: border, alpha: 0.25, width: 8 });

  const edgeLayer = new Graphics();
  for (const line of scene.lines) drawEdge(edgeLayer, line);
  edgeLayer.stroke({ color: border, alpha: 0.44, width: 10 });

  const cards = new Graphics();
  const selection = new Graphics();
  for (const rect of scene.cards) cards.roundRect(rect.x, rect.y, rect.width, rect.height, 18);
  for (const rect of [...scene.cards, ...scene.groups]) {
    if (rect.selected)
      selection.roundRect(rect.x - 4, rect.y - 4, rect.width + 8, rect.height + 8, 20);
  }
  cards.fill(themeColor(host, "--card")).stroke({ color: border, alpha: 0.32, width: 10 });
  selection.stroke({ color: themeColor(host, "--node-ring"), width: 22 });

  const covers = new Container();
  const sceneLayer = new Container();
  sceneLayer.addChild(groupLayer, edgeLayer, cards, covers, selection);
  return { sceneLayer, covers };
}

async function loadCover(source: string) {
  const image = new Image();
  image.crossOrigin = "anonymous";
  image.src = source;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = COVER_WIDTH;
  canvas.height = COVER_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.drawImage(image, 0, 0, COVER_WIDTH, COVER_HEIGHT);
  return canvas;
}

/** 一个场景更新器负责图元和封面资源，GPU 上下文在图谱变化时可以复用。 */
function createScenePainter(app: Application, host: HTMLElement, scheduleDraw: () => void) {
  let current: Container | undefined;
  let sceneDrawn: OverviewScene | undefined;
  let movingIds: ReadonlySet<string> | undefined;
  let lastGesture: OverviewGesture | null = null;
  let movingLayer: Container | undefined;
  let crossing: ReturnType<typeof splitOverviewScene>["crossing"] = [];
  let crossingGraphics: Graphics | undefined;
  let marquee: Graphics | undefined;
  const border = themeColor(host, "--foreground");
  const ring = themeColor(host, "--node-ring");
  let generation = 0;
  const textures = new Map<Cover, Texture>();
  const pending = new Map<string, Promise<HTMLCanvasElement | null>>();

  function rebuild(
    scene: OverviewScene,
    gesture: Extract<OverviewGesture, { type: "move" }> | undefined,
  ) {
    sceneDrawn = scene;
    movingIds = gesture?.ids;
    generation++;
    const active = generation;
    current?.destroy({ children: true });
    const split = gesture && splitOverviewScene(scene, gesture.ids, gesture.anchors);
    const still = geometry(split?.still ?? scene, host);
    const moving = split && geometry(split.moving, host);
    const lifted = new Set(split?.moving.cards.map(({ id }) => id));
    crossing = split?.crossing ?? [];
    crossingGraphics = new Graphics();
    marquee = new Graphics();
    movingLayer = moving?.sceneLayer;
    current = new Container();
    current.addChild(still.sceneLayer, crossingGraphics);
    if (movingLayer) current.addChild(movingLayer);
    current.addChild(marquee);
    app.stage.addChild(current);

    const bySource = new Map<Cover, OverviewCard[]>();
    for (const card of scene.cards) {
      const source = card.preview;
      if (!source || card.width <= 28 || card.height <= 28) continue;
      let uses = bySource.get(source);
      if (!uses) {
        if (bySource.size >= MAX_COVERS) continue;
        uses = [];
        bySource.set(source, uses);
      }
      uses.push(card);
    }
    for (const [source, texture] of textures) {
      if (bySource.has(source)) continue;
      texture.destroy(true);
      textures.delete(source);
    }

    const add = (source: Cover, image?: HTMLCanvasElement) => {
      if (active !== generation) return;
      const texture = textures.get(source) ?? (image && Texture.from(image, true));
      if (!texture) return;
      textures.set(source, texture);
      for (const card of bySource.get(source) ?? []) {
        const sprite = new Sprite(texture);
        sprite.position.set(card.x + 14, card.y + 14);
        sprite.width = card.width - 28;
        sprite.height = card.height - 28;
        const layer = lifted.has(card.id) && moving ? moving.covers : still.covers;
        layer.addChild(sprite);
      }
    };
    const urls: string[] = [];
    for (const source of bySource.keys()) {
      if (typeof source !== "string") add(source, source);
      else if (textures.has(source)) add(source);
      else urls.push(source);
    }
    let index = 0;
    const worker = async () => {
      while (active === generation && index < urls.length) {
        const url = urls[index++];
        let loading = pending.get(url);
        if (!loading) {
          loading = loadCover(url).catch(() => null);
          pending.set(url, loading);
        }
        const image = await loading;
        if (pending.get(url) === loading) pending.delete(url);
        if (image && active === generation) {
          add(url, image);
          scheduleDraw();
        }
      }
    };
    for (let i = 0; i < Math.min(4, urls.length); i++) void worker();
  }

  function draw(scene: OverviewScene, gesture: OverviewGesture | null) {
    const ids = gesture?.type === "move" ? gesture.ids : undefined;
    const rebuildScene = sceneDrawn !== scene || movingIds !== ids;
    if (rebuildScene) rebuild(scene, gesture?.type === "move" ? gesture : undefined);
    if (!rebuildScene && gesture === lastGesture) return;
    lastGesture = gesture;
    if (gesture?.type === "move") {
      const { x, y } = gesture.delta;
      movingLayer?.position.set(x, y);
      if (crossingGraphics && crossing.length) {
        crossingGraphics.clear();
        for (const { line, movingSource } of crossing) {
          if (movingSource) drawEdge(crossingGraphics, line, x, y);
          else drawEdge(crossingGraphics, line, 0, 0, x, y);
        }
        crossingGraphics.stroke({ color: border, alpha: 0.44, width: 10 });
      }
    }
    marquee?.clear();
    if (gesture?.type === "marquee") {
      const { x, y, width, height } = gesture.rect;
      marquee?.rect(x, y, width, height).fill({ color: ring, alpha: 0.15 }).stroke({
        color: ring,
        alpha: 0.8,
        width: 2,
        pixelLine: true,
      });
    }
  }

  return {
    draw,
    bytes: () => Array.from(textures.values()).reduce((sum, t) => sum + t.width * t.height * 4, 0),
    destroy: () => {
      generation++;
      current?.destroy({ children: true });
      textures.forEach((texture) => texture.destroy(true));
      textures.clear();
      pending.clear();
    },
  };
}

const noop = () => {};

/** 只在视口、尺寸或图谱变化时绘制。上下文丢失时把显示权还给编辑器。 */
export default function GpuLayer({
  backend,
  scene,
  onReady,
  onError,
  active = true,
  gestures,
}: {
  backend: GpuBackend;
  scene: OverviewScene;
  onReady: (bytes: number) => void;
  onError: (message: string) => void;
  active?: boolean;
  gestures?: OverviewGestureStore;
}) {
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef(scene);
  const requestDraw = useRef(noop);
  const activeRef = useRef(active);
  const store = useStoreApi<FlowNode, CanvasEdge>();
  useEffect(() => {
    sceneRef.current = scene;
    requestDraw.current();
  }, [scene]);
  useEffect(() => {
    activeRef.current = active;
    if (active) requestDraw.current();
  }, [active]);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const app = new Application();
    let stopped = false;
    let ready = false;
    let frame = 0;
    let painter: ReturnType<typeof createScenePainter> | undefined;
    let unsubscribe: (() => void) | undefined;
    let unsubscribeGestures: (() => void) | undefined;
    const contextLost = (event: Event) => {
      event.preventDefault();
      if (!stopped) onError("GPU 上下文丢失");
    };
    function destroy() {
      unsubscribe?.();
      unsubscribeGestures?.();
      cancelAnimationFrame(frame);
      requestDraw.current = noop;
      if (!app.renderer) return;
      app.canvas.removeEventListener("webglcontextlost", contextLost);
      painter?.destroy();
      app.destroy({ removeView: true }, { children: true });
    }
    let initialized = false;
    void (async () => {
      try {
        await app.init({
          preference: [backend === "webgl2" ? "webgl" : "webgpu"],
          preferWebGLVersion: 2,
          backgroundAlpha: 0,
          resolution: Math.min(window.devicePixelRatio || 1, 2),
          autoDensity: true,
          autoStart: false,
          width: 1,
          height: 1,
        });
        initialized = true;
        if (stopped) {
          app.destroy({ removeView: true }, { children: true });
          return;
        }
        if (
          backend === "webgl2" &&
          (!(app.renderer instanceof WebGLRenderer) || app.renderer.context.webGLVersion !== 2)
        )
          throw new Error("当前环境未提供 WebGL2");
        if (backend === "webgpu" && !(app.renderer instanceof WebGPURenderer))
          throw new Error("当前环境未提供 WebGPU");
        element.appendChild(app.canvas);
        app.canvas.addEventListener("webglcontextlost", contextLost);
        if (app.renderer instanceof WebGPURenderer) {
          void app.renderer.gpu.device.lost.then(() => {
            if (!stopped) onError("WebGPU 设备连接丢失");
          });
        }
        let lastWidth = 0;
        let lastHeight = 0;
        const draw = () => {
          frame = 0;
          try {
            const { width, height, transform } = store.getState();
            if (width <= 0 || height <= 0) return;
            if (width !== lastWidth || height !== lastHeight) {
              app.renderer.resize(width, height);
              lastWidth = width;
              lastHeight = height;
            }
            app.stage.position.set(transform[0], transform[1]);
            app.stage.scale.set(transform[2]);
            painter?.draw(sceneRef.current, gestures?.getState() ?? null);
            app.render();
            if (!ready) {
              ready = true;
              onReady(painter?.bytes() ?? 0);
            }
          } catch (error) {
            if (!stopped) onError(error instanceof Error ? error.message : "GPU 绘制失败");
          }
        };
        const scheduleDraw = () => {
          if (!frame && activeRef.current) frame = requestAnimationFrame(draw);
        };
        requestDraw.current = scheduleDraw;
        painter = createScenePainter(app, element, scheduleDraw);
        unsubscribeGestures = gestures?.subscribe(scheduleDraw);
        scheduleDraw();
        unsubscribe = store.subscribe((next, previous) => {
          if (
            next.transform !== previous.transform ||
            next.width !== previous.width ||
            next.height !== previous.height
          )
            scheduleDraw();
        });
      } catch (error) {
        if (!stopped) onError(error instanceof Error ? error.message : "GPU 初始化失败");
      }
    })();
    return () => {
      stopped = true;
      if (initialized) destroy();
    };
  }, [backend, gestures, onError, onReady, store]);

  return (
    <div
      ref={host}
      aria-hidden="true"
      hidden={!active}
      className="pointer-events-none absolute inset-0"
    />
  );
}
