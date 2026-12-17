import { useEffect, useState } from "react";
import { api, errorText } from "./api";

export function useApi<T>(path: string, revision = 0): { data?: T; error?: string } {
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key: "" });
  const key = `${path}#${revision}`;
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort("timeout"), 15000);
    api<T>(path, { signal: controller.signal })
      .then((data) => setState({ key, data }))
      .catch((error) => {
        if (!controller.signal.aborted || controller.signal.reason === "timeout") {
          setState({
            key,
            error: controller.signal.aborted
              ? "Dịch vụ tạm thời không phản hồi."
              : errorText(error),
          });
        }
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [key, path]);
  return state.key === key ? state : {};
}
