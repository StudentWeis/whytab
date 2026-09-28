// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { deferred } from "./test-utils";

vi.mock("./client", () => ({ extension: true }));
import { searchWeb, useSuggestions } from "./search";

const fetchMock = vi.fn<typeof fetch>();
const contains = vi.fn<() => Promise<boolean>>();
const search = vi.fn();
const response = (term: string) => new Response(JSON.stringify([term, [`${term} 联想`]]));
const advance = (time = 300) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(time);
  });

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock
    .mockReset()
    .mockImplementation(async (input) => response(new URL(String(input)).searchParams.get("q")!));
  contains.mockReset().mockResolvedValue(true);
  search.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("chrome", { permissions: { contains }, search: { query: search } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("关闭、短词或未授权时不发送联想请求", async () => {
  const { result, rerender } = renderHook(({ term, enabled }) => useSuggestions(term, enabled), {
    initialProps: { term: "工作台", enabled: false },
    wrapper: StrictMode,
  });
  await advance(500);
  rerender({ term: "工", enabled: true });
  await advance(500);
  contains.mockResolvedValue(false);
  rerender({ term: "工作台", enabled: true });
  await advance(500);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(result.current).toEqual([]);
});

test("输入防抖，旧请求晚返回也不能覆盖新词联想", async () => {
  const old = deferred<Response>();
  fetchMock.mockReturnValueOnce(old.promise);
  const { result, rerender } = renderHook((term) => useSuggestions(term, true), {
    initialProps: "旧词",
    wrapper: StrictMode,
  });
  await advance(150);
  expect(fetchMock).not.toHaveBeenCalled();
  await advance(150);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const signal = fetchMock.mock.calls[0][1]!.signal!;
  rerender("新词");
  expect(signal.aborted).toBe(true);
  expect(result.current).toEqual([]);
  await advance();
  expect(result.current).toEqual(["新词 联想"]);
  await act(async () => {
    old.resolve(response("旧词"));
    await old.promise;
  });
  expect(result.current).toEqual(["新词 联想"]);
});

test("请求失败保持空联想，不妨碍使用浏览器搜索", async () => {
  fetchMock.mockRejectedValue(new Error("offline"));
  const { result } = renderHook(() => useSuggestions("离线", true), { wrapper: StrictMode });
  await advance();
  expect(result.current).toEqual([]);
  await searchWeb("离线", "browser");
  expect(search).toHaveBeenCalledWith({ text: "离线", disposition: "CURRENT_TAB" });
});

test("超时、关闭或卸载会取消请求，卸载前的防抖计时器也会清理", async () => {
  fetchMock.mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init!.signal!.addEventListener(
          "abort",
          () => reject(new DOMException("aborted", "AbortError")),
          { once: true },
        );
      }),
  );
  const { result, rerender, unmount } = renderHook(
    ({ term, enabled }) => useSuggestions(term, enabled),
    {
      initialProps: { term: "超时", enabled: true },
      wrapper: StrictMode,
    },
  );
  await advance();
  const timedOut = fetchMock.mock.calls[0][1]!.signal!;
  await advance(3500);
  expect(timedOut.aborted).toBe(true);
  expect(result.current).toEqual([]);
  rerender({ term: "关闭", enabled: true });
  await advance();
  const disabled = fetchMock.mock.calls[1][1]!.signal!;
  rerender({ term: "关闭", enabled: false });
  expect(disabled.aborted).toBe(true);
  rerender({ term: "卸载", enabled: true });
  await advance();
  const removed = fetchMock.mock.calls[2][1]!.signal!;
  unmount();
  expect(removed.aborted).toBe(true);
  const pending = renderHook(() => useSuggestions("尚未发送", true));
  pending.unmount();
  await advance(1000);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
