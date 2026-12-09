import { useEffect, useRef, useState } from "react";
import { Panel } from "@xyflow/react";
import { Archive, Download } from "lucide-react";
import { toast } from "sonner";

import { ChromeButton, ChromeTooltip } from "@/components/canvas/chrome/chrome";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError } from "@/utils/requests/request";
import service from "@/utils/requests/service";
import type { SelectionMedia, selectionMediaManifest } from "@/utils/canvas/selection-media";

type Manifest = ReturnType<typeof selectionMediaManifest>;
type ArchiveItem = { asset_id: string; label: string };
type ArchiveStatus = {
  request_key: string;
  state: "queued" | "running" | "ready" | "failed" | "expired";
  total: number;
  processed: number;
  included: ArchiveItem[];
  failed: (ArchiveItem & { reason: string })[];
  message?: string;
};
type Submission = { request_key: string; items: ArchiveItem[] };

const SKIP_LABELS = {
  duplicate: "与选区内另一个节点使用同一文件",
  unsupported: "批量 ZIP 只包含图片和视频",
  unadopted: "未采用任何版本",
  running: "生成中 · 无已采用文件",
  missing: "没有已保存的文件",
};

function archiveItems(files: readonly SelectionMedia[]): ArchiveItem[] {
  return files.map(({ assetId, label }) => ({
    asset_id: assetId,
    label: [...label].slice(0, 500).join(""),
  }));
}

function archivePending(state: ArchiveStatus["state"] | undefined) {
  return state === "queued" || state === "running";
}

function isArchiveStatus(status: ArchiveStatus | null): status is ArchiveStatus {
  return (
    typeof status?.request_key === "string" &&
    Array.isArray(status.included) &&
    Array.isArray(status.failed)
  );
}

export function useSelectionDownload(canvasId: string | undefined, readManifest: () => Manifest) {
  const [view, setView] = useState<"manifest" | "job" | null>(null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [job, setJob] = useState<ArchiveStatus | null>(null);
  const [previous, setPrevious] = useState<ArchiveStatus | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const submission = useRef<Submission | null>(null);
  const [acceptedItems, setAcceptedItems] = useState<ArchiveItem[]>([]);
  const submitting = useRef(false);
  const endpoint = canvasId ? `/canvas/${encodeURIComponent(canvasId)}/media-archives` : null;
  const jobEndpoint = endpoint && job ? `${endpoint}/${job.request_key}` : null;

  useEffect(() => {
    if (!endpoint) return;
    const control = new AbortController();
    void service
      .get<ArchiveStatus | null>(endpoint, undefined, { signal: control.signal, silent: true })
      .then((status) => {
        if (isArchiveStatus(status) && !control.signal.aborted)
          setJob((current) => current ?? status);
      })
      .catch(() => undefined);
    return () => control.abort();
  }, [endpoint]);

  useEffect(() => {
    if (!jobEndpoint || !archivePending(job?.state)) return;
    const control = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const status = await service.get<ArchiveStatus>(jobEndpoint, undefined, {
          signal: control.signal,
          silent: true,
          timeout: 10000,
        });
        if (control.signal.aborted) return;
        setStatusError(false);
        setJob(status);
        if (!archivePending(status.state)) return;
      } catch (error) {
        if (control.signal.aborted) return;
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          setJob(
            (current) =>
              current && { ...current, state: "expired", message: "下载任务已不可访问。" },
          );
          return;
        }
        setStatusError(true);
      }
      timer = setTimeout(poll, 1250);
    };
    timer = setTimeout(poll, 500);
    return () => {
      clearTimeout(timer);
      control.abort();
    };
  }, [jobEndpoint, job?.state]);

  const begin = () => {
    setManifest(readManifest());
    setView("manifest");
  };

  const submit = async (items: ArchiveItem[], isRetry = false) => {
    if (!endpoint || submitting.current || items.length === 0 || items.length > 100) return;
    const last = submission.current;
    const req =
      last && JSON.stringify(last.items) === JSON.stringify(items)
        ? last
        : { request_key: crypto.randomUUID(), items };
    submission.current = req;
    submitting.current = true;
    setBusy(true);
    try {
      const accepted = await service.post<ArchiveStatus>(endpoint, req);
      if (isRetry && job?.state === "ready") setPrevious(job);
      else if (!isRetry) setPrevious(null);
      setAcceptedItems(items);
      setJob(accepted);
      submission.current = null;
      setStatusError(false);
      setView("job");
    } catch {
      return;
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const confirm = () => {
    if (!manifest) return;
    const current = readManifest();
    const items = archiveItems(manifest.files);
    if (JSON.stringify(items) !== JSON.stringify(archiveItems(current.files))) {
      setManifest(current);
      toast.info("选区素材已更新，请确认新清单");
      return;
    }
    void submit(items);
  };

  const saveFile = async (key: string) => {
    if (!endpoint || saving) return;
    setSaving(true);
    try {
      const data = await service.get<Blob>(`${endpoint}/${key}/file`, undefined, {
        responseType: "blob",
        timeout: 600000,
        silent: true,
      });
      if (data.type !== "application/zip") throw new Error("zip response required");
      const href = URL.createObjectURL(data);
      Object.assign(document.createElement("a"), { href, download: "画布素材.zip" }).click();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (error) {
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        if (key === job?.request_key) setJob({ ...job, state: "expired" });
        if (key === previous?.request_key) setPrevious(null);
      }
      toast.error("下载包不可用，请检查任务状态后重试");
    } finally {
      setSaving(false);
    }
  };

  const openJob = () => setView("job");
  const files = manifest?.files ?? [];
  const images = files.filter(({ kind }) => kind === "image").length;
  const retryItems =
    job?.state === "expired" || (job?.state === "failed" && !job.failed.length)
      ? acceptedItems
      : job?.failed.map(({ asset_id, label }) => ({ asset_id, label }));

  return {
    begin,
    entry: endpoint && job && (
      <Panel position="top-center" className="nodrag nopan" data-overview-control>
        <Button size="sm" variant="outline" onClick={openJob}>
          <Archive /> 下载任务{job.state === "queued" && " · 排队中"}
          {job.state === "running" && ` · ${job.processed}/${job.total}`}
        </Button>
      </Panel>
    ),
    dialog: (
      <Dialog open={view !== null} onOpenChange={(open) => !open && setView(null)}>
        <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-lg">
          {view === "manifest" ? (
            <>
              <DialogHeader>
                <DialogTitle>批量下载</DialogTitle>
                <DialogDescription>
                  {files.length
                    ? `${images} 张图片 · ${files.length - images} 段视频`
                    : "选区没有可打包的图片或视频。"}
                </DialogDescription>
              </DialogHeader>
              <div className="min-h-0 space-y-3 overflow-auto">
                {files.length > 0 && (
                  <ul className="divide-border divide-y rounded-md border">
                    {files.map((file) => (
                      <li key={file.assetId} className="px-3 py-2 break-words">
                        {file.kind === "image" ? "图片" : "视频"}/{file.label}
                      </li>
                    ))}
                  </ul>
                )}
                {!!manifest?.skipped.length && (
                  <details>
                    <summary className="cursor-pointer">
                      未纳入 {manifest.skipped.length} 个节点
                    </summary>
                    <ul className="text-muted-foreground mt-2 space-y-1">
                      {manifest.skipped.map((item, index) => (
                        <li key={`${index}-${item.label}`} className="break-words">
                          {item.label} · {SKIP_LABELS[item.reason]}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {files.length > 100 && (
                  <p className="text-destructive">单包最多 100 个文件，请缩小选区。</p>
                )}
              </div>
              <DialogFooter>
                {archivePending(job?.state) ? (
                  <Button onClick={openJob}>查看打包进度</Button>
                ) : (
                  <Button disabled={!files.length || files.length > 100 || busy} onClick={confirm}>
                    打包 {files.length} 个文件
                  </Button>
                )}
              </DialogFooter>
            </>
          ) : (
            job && (
              <>
                <DialogHeader>
                  <DialogTitle>{archiveHeading(job.state)}</DialogTitle>
                  <DialogDescription>
                    {job.message ??
                      (job.state === "ready"
                        ? `${job.included.length} 个可下载 · ${job.failed.length} 个失败`
                        : "关闭对话框后可继续使用画布。")}
                  </DialogDescription>
                </DialogHeader>
                {job.state === "running" && (
                  <div role="status" className="space-y-2">
                    <progress
                      aria-label="打包进度"
                      className="w-full"
                      max={job.total}
                      value={job.processed}
                    />
                    <p>
                      {statusError
                        ? "暂时无法刷新进度，正在重试。"
                        : `已处理 ${job.processed} / ${job.total}`}
                    </p>
                  </div>
                )}
                {!!job.failed.length && (
                  <ul className="text-muted-foreground min-h-0 space-y-1 overflow-auto">
                    {job.failed.map((item) => (
                      <li key={item.asset_id} className="break-words">
                        {item.label} · {item.reason}
                      </li>
                    ))}
                  </ul>
                )}
                <DialogFooter>
                  {(job.state === "ready" || job.state === "failed" || job.state === "expired") &&
                    !!retryItems?.length && (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => void submit(retryItems, true)}
                      >
                        {job.failed.length ? "重试失败项" : "重新打包"}
                      </Button>
                    )}
                  {previous && (
                    <Button
                      variant="outline"
                      disabled={saving}
                      onClick={() => void saveFile(previous.request_key)}
                    >
                      下载上一次 ZIP
                    </Button>
                  )}
                  {job.state === "ready" && (
                    <Button disabled={saving} onClick={() => void saveFile(job.request_key)}>
                      {saving ? "正在下载…" : "下载 ZIP"}
                    </Button>
                  )}
                </DialogFooter>
              </>
            )
          )}
        </DialogContent>
      </Dialog>
    ),
  };
}

function archiveHeading(state: ArchiveStatus["state"]) {
  return {
    queued: "等待打包",
    running: "正在打包",
    ready: "打包完成",
    failed: "打包失败",
    expired: "下载包已过期",
  }[state];
}

export function SelectionDownloadButton({
  count,
  onClick,
}: {
  count: number;
  onClick: () => void;
}) {
  const label = `批量下载 · ${count} 个文件`;
  return (
    <ChromeTooltip label={label}>
      <ChromeButton size="lg" aria-label={label} aria-haspopup="dialog" onClick={onClick}>
        <Download />
        <span className="hidden sm:inline">批量下载</span>
        <span>{count}</span>
      </ChromeButton>
    </ChromeTooltip>
  );
}
