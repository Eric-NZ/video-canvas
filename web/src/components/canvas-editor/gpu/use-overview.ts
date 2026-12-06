import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { useStore, useStoreApi } from "@xyflow/react";
import type { CanvasEdge, FlowNode } from "@/types";
import {
  createOverviewScene,
  nextOverviewDetail,
  overviewMinimumZoom,
  type GpuBackend,
} from "./overview-scene";

function subscribeToZoomBand(
  store: ReturnType<typeof useStoreApi<FlowNode, CanvasEdge>>,
  enabled: boolean,
) {
  let low = enabled && nextOverviewDetail(false, store.getState().transform[2]);
  return {
    read: () => low,
    subscribe: (notify: () => void) => {
      if (!enabled) return () => {};
      const update = () => {
        const next = nextOverviewDetail(low, store.getState().transform[2]);
        if (next === low) return;
        low = next;
        notify();
      };
      const unsubscribe = store.subscribe((next, previous) => {
        if (next.transform[2] !== previous.transform[2]) update();
      });
      update();
      return unsubscribe;
    },
  };
}

/** 缩放只在跨过滞回区间时触发组件更新，GPU 首帧就绪前保持 DOM。 */
export function useGpuOverview(
  backend: GpuBackend | undefined,
  nodes: FlowNode[],
  edges: CanvasEdge[],
) {
  const store = useStoreApi<FlowNode, CanvasEdge>();
  const enabled = !!backend && nodes.length >= 200;
  const zoomBand = useMemo(() => subscribeToZoomBand(store, enabled), [enabled, store]);
  const lowZoom = useSyncExternalStore(zoomBand.subscribe, zoomBand.read, zoomBand.read);
  const [ready, setReady] = useState<GpuBackend>();
  const [failed, setFailed] = useState<GpuBackend>();
  const available = enabled && failed !== backend;
  const requested = available && lowZoom;
  const active = requested && ready === backend;
  // 预览打开后先准备 GPU 上下文，整图缩入视口时可以尽早切换。
  const mount = !!backend && failed !== backend && (enabled || ready === backend);
  const width = useStore((state) => (available ? state.width : 0));
  const height = useStore((state) => (available ? state.height : 0));

  const scene = useMemo(
    () => (available || mount ? createOverviewScene(nodes, edges) : undefined),
    [available, edges, mount, nodes],
  );
  const bounds = useMemo(() => {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const rect of [...(scene?.cards ?? []), ...(scene?.groups ?? [])]) {
      left = Math.min(left, rect.x);
      right = Math.max(right, rect.x + rect.width);
      top = Math.min(top, rect.y);
      bottom = Math.max(bottom, rect.y + rect.height);
    }
    return { width: right - left, height: bottom - top };
  }, [scene]);

  const onReady = useCallback(() => setReady(backend), [backend]);
  const onError = useCallback(() => {
    setFailed(backend);
    setReady(undefined);
  }, [backend]);

  return {
    scene,
    active,
    mount,
    requested,
    minZoom: available ? overviewMinimumZoom(bounds, { width, height }) : undefined,
    onReady,
    onError,
  };
}
