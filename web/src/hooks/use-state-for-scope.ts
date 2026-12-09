import { useState } from "react";

/** 在渲染时重置属于旧页面、筛选或请求的局部状态。 */
export function useStateForScope<Value>(scope: readonly unknown[], initial: Value) {
  const [previous, setPrevious] = useState(scope);
  const [value, setValue] = useState(initial);
  if (
    previous.length !== scope.length ||
    scope.some((item, index) => !Object.is(item, previous[index]))
  ) {
    setPrevious(scope);
    setValue(initial);
    return [initial, setValue] as const;
  }
  return [value, setValue] as const;
}
