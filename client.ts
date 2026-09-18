import { useCallback, useEffect, useRef, useState } from "react";
import { W, readLegacy, errorMessage } from "./runtime";
import type { Command, LegacySite, State } from "./types";

export const extension = Boolean(globalThis.chrome?.runtime?.id);
type Request =
  | { type: "load"; legacy?: LegacySite[]; engine?: string | null }
  | { type: "mutate"; revision: number; command: Command };

async function request(message: Request): Promise<State | null> {
  if (extension) {
    const result = await chrome.runtime.sendMessage({ workspace: true, ...message });
    if (!result?.ok) throw new Error(result?.error || "后台未响应，请重新加载扩展。");
    return result.state === null ? null : W.validate(result.state);
  }
  const execute = () => {
    const raw = localStorage.getItem(W.key);
    let state = raw === null ? null : W.validate(JSON.parse(raw));
    if (message.type === "load") {
      if (!state && message.legacy) {
        state = W.migrate(message.legacy, message.engine);
        localStorage.setItem(W.key, JSON.stringify(state));
      }
    } else {
      if (!state || state.revision !== message.revision)
        throw new Error("数据已在其他页面更新，请关闭对话框后重试。");
      state = W.apply(state, message.command);
      localStorage.setItem(W.key, JSON.stringify(state));
    }
    return state;
  };
  return navigator.locks ? navigator.locks.request(W.key, execute) : execute();
}

export async function loadWorkspace(): Promise<State> {
  const state = await request({ type: "load" });
  if (state) return state;
  const migrated = await request({
    type: "load",
    legacy: readLegacy(),
    engine: localStorage.getItem("wei-workspace-engine"),
  });
  if (!migrated) throw new Error("工作台尚未初始化。");
  return migrated;
}

export function subscribe(callback: () => void) {
  if (extension) {
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && changes[W.key]) callback();
    };
    chrome.storage.onChanged.addListener(changed);
    return () => chrome.storage.onChanged.removeListener(changed);
  }
  const changed = (event: StorageEvent) => {
    if (event.key === W.key || event.key === null) callback();
  };
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
}

export function useWorkspace() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const saving = useRef(false);
  const accept = useCallback((next: State) => {
    setState((previous) => (!previous || next.revision >= previous.revision ? next : previous));
  }, []);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const next = await loadWorkspace();
        if (active) {
          accept(next);
          setError("");
        }
      } catch (error) {
        if (active) setError(errorMessage(error));
      }
    };
    const unsubscribe = subscribe(() => void refresh());
    void refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, [accept]);
  const mutate = useCallback(
    async (command: Command, revision: number) => {
      if (saving.current) throw new Error("正在保存，请稍后重试。");
      saving.current = true;
      setPending(true);
      try {
        const next = await request({ type: "mutate", revision, command });
        if (!next) throw new Error("后台未返回保存结果。");
        accept(next);
        return next;
      } catch (error) {
        try {
          accept(await loadWorkspace());
        } catch {
          /* 保留现有页面和输入。 */
        }
        throw error;
      } finally {
        saving.current = false;
        setPending(false);
      }
    },
    [accept],
  );
  return { state, error, pending, mutate };
}
