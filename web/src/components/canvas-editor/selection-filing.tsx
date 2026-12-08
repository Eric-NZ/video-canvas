import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { ScanFace } from "lucide-react";

import type { AssetDto } from "@/api/asset/type";
import { FILING_BATCH_LIMIT, type FilingBatch } from "@/api/virtual-human/filing-batch";
import { ChromeButton, ChromeTooltip } from "@/components/canvas/chrome/chrome";
import { EnrollDialog } from "@/components/virtual-human/enroll-dialog";
import { FilingBatchDialog } from "@/components/virtual-human/filing-batch-dialog";
import { FilingRecords } from "@/components/virtual-human/filing-records";
import { HumanDetailDialog } from "@/components/virtual-human/human-detail-dialog";
import { useVirtualHumans } from "@/hooks/use-virtual-humans";
import type { SelectionMedia } from "@/utils/canvas/selection-media";
import { humanOfAsset } from "@/utils/virtual-human/virtual-human";

function filingAsset(file: SelectionMedia): AssetDto {
  return {
    id: file.assetId,
    url: file.src,
    kind: "image",
    mimeType: "",
    byteSize: 0,
    width: null,
    height: null,
    durationMs: null,
    fileName: file.label,
  };
}

type FilingActions = {
  ready: boolean;
  existing: ReturnType<typeof humanOfAsset>;
  submit: (file: SelectionMedia) => void;
  batch: (files: SelectionMedia[]) => void;
};

const FilingContext = createContext<FilingActions | null>(null);
const useFiling = () => useContext(FilingContext);

export function SelectionFilingProvider({
  children,
  enabled,
}: {
  children: ReactNode;
  enabled: boolean;
}) {
  const people = useVirtualHumans(enabled);
  const { humans, filingReady, filingChannels, reload, upsert, drop } = people;
  const existing = useMemo(() => humanOfAsset(humans ?? []), [humans]);
  const [single, setSingle] = useState<AssetDto | null>(null);
  const [batch, setBatch] = useState<AssetDto[] | null>(null);
  const [record, setRecord] = useState<FilingBatch | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const actions = useMemo<FilingActions>(
    () => ({
      ready: filingReady,
      existing,
      submit(file) {
        const human = existing.get(file.assetId);
        if (human) setDetail(human.id);
        else if (filingReady) setSingle(filingAsset(file));
      },
      batch(files) {
        if (filingReady) setBatch(files.filter(({ kind }) => kind === "image").map(filingAsset));
      },
    }),
    [existing, filingReady],
  );

  return (
    <FilingContext.Provider value={enabled ? actions : null}>
      {children}
      {enabled && (
        <>
          <EnrollDialog
            asset={single}
            humans={humans ?? []}
            channels={filingChannels}
            onClose={() => setSingle(null)}
            onDone={(human) => {
              upsert(human);
              setSingle(null);
              setDetail(human.id);
            }}
          />
          <FilingBatchDialog
            assets={batch}
            humans={humans ?? []}
            channels={filingChannels}
            onClose={() => setBatch(null)}
            onAccepted={reload}
            onDone={(result) => {
              setBatch(null);
              setRecord(result);
            }}
          />
          <FilingRecords
            open={record !== null}
            seed={record}
            humans={people}
            onClose={() => setRecord(null)}
          />
          <HumanDetailDialog
            human={humans?.find(({ id }) => id === detail) ?? null}
            humans={humans ?? []}
            filingReady={filingReady}
            channels={filingChannels}
            onClose={() => setDetail(null)}
            onChange={upsert}
            onRemoved={(id) => {
              drop(id);
              setDetail(null);
            }}
            onBatchAccepted={reload}
            onBatch={(result) => {
              setDetail(null);
              setRecord(result);
            }}
          />
        </>
      )}
    </FilingContext.Provider>
  );
}

export function NodeFilingButton({ file }: { file: SelectionMedia | undefined }) {
  const filing = useFiling();
  if (!filing || file?.kind !== "image") return null;
  const prior = filing.existing.get(file.assetId);
  if (!filing.ready && !prior) return null;
  const label = prior ? "查看人像备案" : "备案虚拟人像";
  return (
    <ChromeTooltip label={label}>
      <ChromeButton aria-label={label} aria-haspopup="dialog" onClick={() => filing.submit(file)}>
        <ScanFace />
      </ChromeButton>
    </ChromeTooltip>
  );
}

export function SelectionFilingButton({ files }: { files: SelectionMedia[] }) {
  const filing = useFiling();
  const images = files.filter(({ kind }) => kind === "image");
  if (!filing?.ready || !images.length) return null;
  const label = `批量备案 ${images.length} 张`;
  return (
    <ChromeTooltip
      label={images.length > FILING_BATCH_LIMIT ? `每批最多 ${FILING_BATCH_LIMIT} 张` : label}
    >
      <ChromeButton
        size="lg"
        aria-label={label}
        aria-haspopup="dialog"
        disabled={images.length > FILING_BATCH_LIMIT}
        onClick={() => filing.batch(images)}
      >
        <ScanFace />
        <span className="hidden sm:inline">批量备案</span>
        <span>{images.length}</span>
      </ChromeButton>
    </ChromeTooltip>
  );
}
