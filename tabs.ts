import { useEffect, useState } from "react";
import { extension } from "./client";
import { errorMessage } from "./runtime";

export function tabGroup(tab: chrome.tabs.Tab): string {
  try {
    const url = new URL(tab.url ?? "");
    return url.host || url.protocol;
  } catch {
    return "其他页面";
  }
}

export async function focusTab(tab: chrome.tabs.Tab) {
  if (tab.id === undefined) throw new Error("标签页已不可用。");
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

export function useOpenTabs() {
  const [tabs, setTabs] = useState<chrome.tabs.Tab[]>([]);
  const [windowId, setWindowId] = useState<number>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!extension) return;
    let active = true;
    let generation = 0;
    async function refresh() {
      const request = ++generation;
      try {
        const [all, current] = await Promise.all([
          chrome.tabs.query({}),
          chrome.windows.getCurrent(),
        ]);
        if (!active || request !== generation) return;
        const own = chrome.runtime.getURL("index.html");
        setTabs(
          all.filter(
            (tab) =>
              tab.id !== undefined && tab.url !== "chrome://newtab/" && !tab.url?.startsWith(own),
          ),
        );
        setWindowId(current.id);
        setError("");
      } catch (error) {
        if (active && request === generation) setError(errorMessage(error));
      }
    }
    const changed = () => {
      void refresh();
    };
    const events = [
      chrome.tabs.onCreated,
      chrome.tabs.onRemoved,
      chrome.tabs.onUpdated,
      chrome.tabs.onActivated,
      chrome.tabs.onMoved,
      chrome.tabs.onAttached,
      chrome.tabs.onDetached,
    ];
    events.forEach((event) => event.addListener(changed));
    changed();
    return () => {
      active = false;
      events.forEach((event) => event.removeListener(changed));
    };
  }, []);
  return { tabs, windowId, error };
}
