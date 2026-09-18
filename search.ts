import { useEffect, useState } from "react";
import { extension } from "./client";
import type { Engine } from "./types";

export async function searchWeb(term: string, engine: Engine) {
  if (!term.trim()) return;
  if (engine === "browser") {
    if (!extension)
      throw new Error("跟随浏览器搜索需在扩展中使用；预览可选择 Google、Bing 或 DuckDuckGo。");
    await chrome.search.query({ text: term, disposition: "CURRENT_TAB" });
  } else {
    const urls = {
      google: "https://www.google.com/search?q=",
      bing: "https://www.bing.com/search?q=",
      duckduckgo: "https://duckduckgo.com/?q=",
    };
    window.location.assign(urls[engine] + encodeURIComponent(term));
  }
}

export function useSuggestions(term: string, enabled: boolean) {
  const [result, setResult] = useState({ term: "", items: [] as string[] });
  useEffect(() => {
    if (!extension || !enabled || term.length < 2) return;
    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(async () => {
      timeout = setTimeout(() => controller.abort(), 3500);
      try {
        if (
          !(await chrome.permissions.contains({
            origins: ["https://suggestqueries.google.com/*"],
          })) ||
          controller.signal.aborted
        )
          return;
        const response = await fetch(
          `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(term)}`,
          { signal: controller.signal, credentials: "omit" },
        );
        if (!response.ok) throw new Error("联想服务暂不可用");
        const data = await response.json();
        if (controller.signal.aborted) return;
        const items: string[] = Array.isArray(data[1])
          ? data[1].filter((item: unknown) => typeof item === "string").slice(0, 6)
          : [];
        setResult({ term, items });
      } catch {
        if (!controller.signal.aborted) setResult({ term, items: [] });
      } finally {
        clearTimeout(timeout);
      }
    }, 280);
    return () => {
      clearTimeout(timer);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [term, enabled]);
  return enabled && result.term === term ? result.items : [];
}
