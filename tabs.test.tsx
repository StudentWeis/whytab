// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vite-plus/test";
import { deferred } from "./test-utils";

const listeners = new Set<() => void>();
const event = {
  addListener: (fn: () => void) => listeners.add(fn),
  removeListener: (fn: () => void) => listeners.delete(fn),
};
const query = vi.fn<() => Promise<chrome.tabs.Tab[]>>();
const update = vi.fn().mockResolvedValue({});
const focus = vi.fn().mockResolvedValue({});
const tab = (id: number, url: string) => ({ id, url, windowId: 7 }) as chrome.tabs.Tab;
let api: typeof import("./tabs");
beforeAll(async () => {
  vi.stubGlobal("chrome", {
    runtime: { id: "test", getURL: (path: string) => `chrome-extension://test/${path}` },
    tabs: {
      query,
      update,
      onCreated: event,
      onRemoved: event,
      onUpdated: event,
      onActivated: event,
      onMoved: event,
      onAttached: event,
      onDetached: event,
    },
    windows: { getCurrent: async () => ({ id: 7 }), update: focus },
  });
  api = await import("./tabs");
});
afterEach(() => {
  cleanup();
  expect(listeners.size).toBe(0);
  vi.clearAllMocks();
});
afterAll(() => vi.unstubAllGlobals());

test("实时读取排除新标签页，旧请求不能覆盖新结果，卸载清理监听", async () => {
  query.mockResolvedValue([
    tab(1, "https://example.com/a"),
    tab(2, "chrome-extension://test/index.html"),
    tab(3, "chrome://newtab/"),
  ]);
  const { result } = renderHook(() => api.useOpenTabs());
  await waitFor(() => expect(result.current.tabs.map((item) => item.id)).toEqual([1]));
  const slow = deferred<chrome.tabs.Tab[]>();
  query.mockReturnValueOnce(slow.promise).mockResolvedValueOnce([tab(4, "https://example.com/b")]);
  act(() => {
    listeners.forEach((fn) => fn());
    listeners.forEach((fn) => fn());
  });
  await waitFor(() => expect(result.current.tabs.map((item) => item.id)).toEqual([4]));
  await act(async () => {
    slow.resolve([tab(1, "https://example.com/a")]);
    await slow.promise;
  });
  expect(result.current.tabs.map((item) => item.id)).toEqual([4]);
});

test("切换使用指定标签 ID 和窗口，不按同域页面猜测；失败不切换窗口", async () => {
  await api.focusTab(tab(42, "https://example.com/a"));
  expect(update).toHaveBeenCalledWith(42, { active: true });
  expect(focus).toHaveBeenCalledWith(7, { focused: true });
  focus.mockClear();
  update.mockRejectedValueOnce(new Error("已关闭"));
  await expect(api.focusTab(tab(42, "https://example.com/a"))).rejects.toThrow("已关闭");
  expect(focus).not.toHaveBeenCalled();
});

test("开发服务按端口分组", () => {
  expect(api.tabGroup(tab(1, "http://localhost:3000/a"))).toBe("localhost:3000");
  expect(api.tabGroup(tab(2, "http://localhost:5173/a"))).toBe("localhost:5173");
});
