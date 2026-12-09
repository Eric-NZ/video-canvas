/** 让当前订阅有机会撤销首个请求，例如 StrictMode 重建 effect 或同批次内更换目标。 */
export function startEffectRequest(request: () => void): () => void {
  let cancelled = false;
  queueMicrotask(() => {
    if (!cancelled) request();
  });
  return () => {
    cancelled = true;
  };
}
