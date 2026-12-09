import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Manifest } from "vite";

import { installDom } from "@/tests/helpers/dom";

test("生产构建的按需页面可执行，跨分包依赖已初始化", async () => {
  const output = await mkdtemp(join(tmpdir(), "video-canvas-routes-"));
  try {
    const build = Bun.spawn(
      [
        process.execPath,
        "node_modules/vite/bin/vite.js",
        "build",
        "--manifest",
        "--outDir",
        output,
      ],
      { stdout: "ignore", stderr: "pipe" },
    );
    const [status, stderr] = await Promise.all([build.exited, new Response(build.stderr).text()]);
    if (status !== 0) throw new Error(stderr);
    const manifest: Manifest = await Bun.file(join(output, ".vite", "manifest.json")).json();
    const routes = Object.entries(manifest).filter(
      ([source, asset]) => source.startsWith("src/pages/") && asset.isDynamicEntry,
    );
    expect(routes.map(([source]) => source)).toContain("src/pages/drama/index.tsx");
    expect(routes.map(([source]) => source)).toContain("src/pages/canvas/index.tsx");

    const dom = await installDom();
    try {
      for (const [source, asset] of routes) {
        try {
          await import(pathToFileURL(join(output, asset.file)).href);
        } catch (error) {
          throw new Error(`生产页面模块加载失败：${source}`, { cause: error });
        }
      }
    } finally {
      dom.restore();
    }
  } finally {
    await rm(output, { recursive: true, force: true });
  }
}, 20_000);
