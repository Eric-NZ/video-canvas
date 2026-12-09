import { useCallback, useEffect, useState } from "react";
import { startEffectRequest } from "@/utils/requests/start-effect-request";

import { getMarketingProject } from "@/api/marketing";
import type { Project } from "@/api/marketing/type";
import { useMarketingStore } from "@/store/marketing";

/**
 * 一个营销项目的详情：读本地缓存，打开页面时拉一次，之后靠 WebSocket 推送并进缓存；
 * 页面开着期间登记为「正在看」，断线重连后会重新拉详情对账。
 * @param id 项目 ID
 * @returns project 详情；status 加载状态（拉失败显示「项目不存在或加载失败」）；reload 重新拉
 */
export function useMarketingProject(id: string | undefined) {
  const project: Project | undefined = useMarketingStore((state) =>
    id ? state.projects[id] : undefined,
  );
  const [failedId, setFailedId] = useState<string>();
  const status = project ? "ready" : failedId && failedId === id ? "error" : "loading";

  const load = useCallback(async () => {
    if (!id) return;
    try {
      useMarketingStore.getState().setProject(await getMarketingProject(id));
      setFailedId((failed) => (failed === id ? undefined : failed));
    } catch {
      // 全局提示已弹；有缓存时继续用缓存，没有缓存显示失败态
      setFailedId(id);
    }
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const stop = useMarketingStore.getState().watch(id);
    const cancel = startEffectRequest(load);
    return () => {
      cancel();
      stop();
    };
  }, [id, load]);

  return { project, status, reload: load };
}
