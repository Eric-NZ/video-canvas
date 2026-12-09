import { useCallback, useEffect, useRef, useState } from "react";
import { useStateForScope } from "@/hooks/use-state-for-scope";

import type { CursorPage } from "@/api/admin/users/type.d";

type ListLoad = "loading" | "ready" | "error";

/**
 * 游标分页列表：首屏加载、「加载更多」追加、失败可重试。
 * key 变化（换用户、换筛选、外部刷新）就从头加载，旧请求的结果会被丢弃。
 * 用户详情的各页签和后台的使用记录、操作审计共用。
 * @param key 请求身份，变化时重新加载
 * @param load 取一页；cursor 为 null 表示第一页
 */
export function useCursorList<T>(
  key: string,
  load: (cursor: string | null) => Promise<CursorPage<T>>,
) {
  const [attempt, setAttempt] = useState(0);
  const scope = [key, attempt];
  const [items, setItems] = useStateForScope<T[]>(scope, []);
  const [cursor, setCursor] = useStateForScope<string | null>(scope, null);
  const [state, setState] = useStateForScope<ListLoad>(scope, "loading");
  const [loadingMore, setLoadingMore] = useStateForScope(scope, false);
  const seq = useRef(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    const mine = ++seq.current;
    loadRef
      .current(null)
      .then((page) => {
        if (mine !== seq.current) return;
        setItems(page.items);
        setCursor(page.next_cursor);
        setState("ready");
      })
      .catch(() => {
        // 全局 toast 已弹；页签里给「加载失败 · 重试」
        if (mine === seq.current) setState("error");
      });
    return () => {
      seq.current += 1;
    };
  }, [key, attempt, setCursor, setItems, setState]);

  const more = useCallback(() => {
    if (!cursor || loadingMore) return;
    const mine = seq.current;
    setLoadingMore(true);
    loadRef
      .current(cursor)
      .then((page) => {
        if (mine !== seq.current) return;
        setItems((prev) => [...prev, ...page.items]);
        setCursor(page.next_cursor);
      })
      .catch(() => undefined)
      .finally(() => {
        if (mine === seq.current) setLoadingMore(false);
      });
  }, [cursor, loadingMore, setCursor, setItems, setLoadingMore]);

  return {
    items,
    state,
    hasMore: cursor !== null,
    loadingMore,
    more,
    retry: () => setAttempt((n) => n + 1),
  };
}
