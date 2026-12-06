import { useCallback, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { createBenchmarkThumbnails } from "./fixtures";
import { createBenchmarkScene, type BenchmarkMotion } from "./scenario";
import { BenchmarkStage, type BenchmarkRenderer, type BenchmarkResult } from "./stage";
import "@/index.css";

const renderers = {
  dom: "DOM",
  "dom-cull": "DOM + 视口裁剪",
  webgl2: "WebGL2",
  webgpu: "WebGPU",
} satisfies Record<BenchmarkRenderer, string>;
const rendererChoices = Object.keys(renderers) as BenchmarkRenderer[];
const sizes = [200, 1000, 2000];
const motions: BenchmarkMotion[] = ["平移", "缩放", "近景拖动"];
const controlClass =
  "h-9 rounded-lg border border-border bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";

function BenchmarkPage() {
  const [count, setCount] = useState(200);
  const [renderer, setRenderer] = useState<BenchmarkRenderer>("dom");
  const [motion, setMotion] = useState<BenchmarkMotion>("平移");
  const [run, setRun] = useState(false);
  const [reset, setReset] = useState(0);
  const [gpuBytes, setGpuBytes] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<Record<string, BenchmarkResult>>({});
  const [thumbnails] = useState(createBenchmarkThumbnails);
  const scene = useMemo(() => createBenchmarkScene(count), [count]);
  const allowed = motion === "近景拖动" ? rendererChoices.slice(0, 2) : rendererChoices;
  const gpu = renderer === "webgl2" || renderer === "webgpu";
  const key = (mode: BenchmarkRenderer) => `${count}/${motion}/${mode}`;
  const testKey = key(renderer);
  const record = useCallback(
    (result: BenchmarkResult | null) => {
      setRun(false);
      if (result) setHistory((previous) => ({ ...previous, [testKey]: result }));
    },
    [testKey],
  );
  const fail = useCallback((message: string) => {
    setError(message);
    setRun(false);
  }, []);
  const resetStage = () => {
    setError("");
    setGpuBytes(null);
    setReset((value) => value + 1);
  };

  return (
    <main className="bg-background text-foreground flex h-dvh min-h-120 flex-col">
      <header className="border-border z-10 flex flex-wrap items-end gap-x-4 gap-y-2 border-b px-4 py-3">
        <div className="mr-3 min-w-36 self-center">
          <h1 className="text-base font-semibold">画布性能基准</h1>
          <p className="text-muted-foreground text-xs tabular-nums">
            {scene.cards.length} 节点 · {scene.lines.length} 连线
          </p>
        </div>
        <label className="text-muted-foreground grid gap-1 text-xs">
          节点数量
          <select
            className={cn(controlClass, "text-foreground tabular-nums")}
            disabled={run}
            value={count}
            onChange={(event) => {
              setCount(Number(event.target.value));
              resetStage();
            }}
          >
            {sizes.map((size) => (
              <option key={size}>{size}</option>
            ))}
          </select>
        </label>
        <label className="text-muted-foreground grid gap-1 text-xs">
          渲染方式
          <select
            className={cn(controlClass, "text-foreground")}
            disabled={run}
            value={renderer}
            onChange={(event) => {
              setRenderer(event.target.value as BenchmarkRenderer);
              resetStage();
            }}
          >
            {allowed.map((mode) => (
              <option key={mode} value={mode}>
                {renderers[mode]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-muted-foreground grid gap-1 text-xs">
          测试动作
          <select
            className={cn(controlClass, "text-foreground")}
            disabled={run}
            value={motion}
            onChange={(event) => {
              const next = event.target.value as BenchmarkMotion;
              setMotion(next);
              if (next === "近景拖动" && gpu) setRenderer("dom");
              resetStage();
            }}
          >
            {motions.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          disabled={run || (gpu && (gpuBytes === null || Boolean(error)))}
          onClick={() => {
            setError("");
            setRun(true);
          }}
        >
          <Play />
          {run ? "测量中" : "运行测试"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="icon"
          title="重置视口"
          aria-label="重置视口"
          disabled={run}
          onClick={resetStage}
        >
          <RotateCcw />
        </Button>
      </header>
      <div className={cn("relative min-h-48 flex-1 overflow-hidden", run && "pointer-events-none")}>
        <BenchmarkStage
          key={`${testKey}/${reset}`}
          scene={scene}
          thumbnails={thumbnails}
          renderer={renderer}
          motion={motion}
          running={run}
          ready={!gpu || gpuBytes !== null}
          onResult={record}
          onGpuReady={setGpuBytes}
          onError={fail}
        />
        {gpu && (error || gpuBytes === null) && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center p-5">
            <p
              role={error ? "alert" : "status"}
              className="border-border bg-card text-card-foreground max-w-md rounded-xl border p-4 text-sm"
            >
              {error ? `${renderers[renderer]} · ${error}` : `正在初始化 ${renderers[renderer]}`}
            </p>
          </div>
        )}
      </div>
      <section
        className="border-border h-40 shrink-0 overflow-auto border-t px-4 py-2.5"
        aria-label="测量结果"
      >
        <div className="text-muted-foreground flex gap-4 text-xs tabular-nums" aria-live="polite">
          <span>{motion === "近景拖动" ? "100% 缩放 · 视口内 1 个节点" : "起始视口显示全图"}</span>
          {gpuBytes !== null && <span>封面纹理估算 {(gpuBytes / 1048576).toFixed(2)} MiB</span>}
          {!gpu && error && <span role="alert">{error}</span>}
        </div>
        <table className="mt-2 w-full min-w-150 text-left text-sm tabular-nums">
          <thead className="text-muted-foreground text-xs">
            <tr>
              <th scope="col">渲染方式</th>
              <th scope="col">帧间隔 p95</th>
              <th scope="col">≥50 ms 帧</th>
              <th scope="col">漏刷估算</th>
              <th scope="col">挂载 DOM 节点</th>
              <th scope="col">刷新率估算</th>
            </tr>
          </thead>
          <tbody>
            {allowed.map((mode) => {
              const result = history[key(mode)];
              if (!result) return null;
              return (
                <tr key={mode} className="border-border border-t [&>td]:py-1.5">
                  <td>{renderers[mode]}</td>
                  <td>{result.p95.toFixed(1)} ms</td>
                  <td>{result.longFrames}</td>
                  <td>{result.missedFrames}</td>
                  <td>{result.mounted}</td>
                  <td>{result.hz} Hz</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </main>
  );
}

const theme = matchMedia("(prefers-color-scheme: dark)");
const syncTheme = () => document.documentElement.classList.toggle("dark", theme.matches);
syncTheme();
theme.addEventListener("change", syncTheme);
createRoot(document.getElementById("root")!).render(
  <MemoryRouter>
    <BenchmarkPage />
  </MemoryRouter>,
);
