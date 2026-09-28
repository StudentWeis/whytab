// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vite-plus/test";
import { W } from "./runtime";
import { deferred } from "./test-utils";
import type { Command, State } from "./types";

type Listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void;
type Request = { type: string; revision?: number; command?: Command; legacy?: unknown };
const listeners = new Set<Listener>();
const sendMessage = vi.fn<(message: Request) => Promise<unknown>>();
const chromeMock = {
  runtime: { id: "vitest", sendMessage },
  storage: {
    onChanged: {
      addListener: (listener: Listener) => listeners.add(listener),
      removeListener: (listener: Listener) => listeners.delete(listener),
    },
  },
};
let useWorkspace: typeof import("./client").useWorkspace;
let stored: State;
const add: Command = { type: "add", node: { type: "folder", name: "新目录" } };
const reply = (state: State) => ({ ok: true, state: structuredClone(state) });
function changed(key = W.key, area = "local") {
  for (const listener of listeners) listener({ [key]: { newValue: stored } }, area);
}

beforeAll(async () => {
  // 扩展环境必须在 client 模块初始化前提供。
  vi.stubGlobal("chrome", chromeMock);
  ({ useWorkspace } = await import("./client"));
});
beforeEach(() => {
  stored = W.migrate([]);
  sendMessage.mockReset().mockImplementation(async () => reply(stored));
});
afterEach(() => {
  cleanup();
  expect(listeners.size).toBe(0);
});
afterAll(() => vi.unstubAllGlobals());

async function mount() {
  const hook = renderHook(() => useWorkspace(), { wrapper: StrictMode });
  await waitFor(() => expect(hook.result.current.state).toEqual(stored));
  return hook;
}

test("StrictMode 下只保留一份订阅，只响应工作台存储变化，卸载后停止接收", async () => {
  const { result, unmount } = await mount();
  expect(listeners.size).toBe(1);
  const requests = sendMessage.mock.calls.length;
  act(() => {
    changed("unrelated");
    changed(W.key, "sync");
  });
  expect(sendMessage).toHaveBeenCalledTimes(requests);
  stored = W.apply(stored, add);
  act(() => changed());
  await waitFor(() => expect(result.current.state).toEqual(stored));
  unmount();
  const afterUnmount = sendMessage.mock.calls.length;
  changed();
  expect(sendMessage).toHaveBeenCalledTimes(afterUnmount);
});

test("较早的读取晚返回时，不能让页面退回旧版本", async () => {
  const { result } = await mount();
  const older = W.apply(stored, add);
  const newer = W.apply(older, { type: "settings", patch: { theme: "dark" } });
  const slow = deferred<unknown>();
  sendMessage.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(reply(newer));
  act(() => {
    changed();
    changed();
  });
  await waitFor(() => expect(result.current.state).toEqual(newer));
  await act(async () => {
    slow.resolve(reply(older));
    await slow.promise;
  });
  expect(result.current.state).toEqual(newer);
});

test("保存完成前保留已保存状态，并阻止重复提交", async () => {
  const { result } = await mount();
  const next = W.apply(stored, add);
  const response = deferred<unknown>();
  sendMessage.mockClear().mockReturnValueOnce(response.promise);
  let saving!: Promise<State>;
  act(() => {
    saving = result.current.mutate(add, stored.revision);
  });
  expect(result.current.pending).toBe(true);
  expect(result.current.state).toEqual(stored);
  await expect(result.current.mutate(add, stored.revision)).rejects.toThrow("正在保存");
  expect(sendMessage).toHaveBeenCalledTimes(1);
  await act(async () => {
    response.resolve(reply(next));
    await saving;
  });
  expect(result.current.state).toEqual(next);
  expect(result.current.pending).toBe(false);
});

test("保存失败不显示成功状态，解除忙碌后允许用户重试", async () => {
  const { result } = await mount();
  sendMessage.mockResolvedValueOnce({ ok: false, error: "quota" });
  await act(async () => {
    await expect(result.current.mutate(add, 0)).rejects.toThrow("quota");
  });
  expect(result.current.state).toEqual(stored);
  expect(result.current.pending).toBe(false);
  const next = W.apply(stored, add);
  sendMessage.mockResolvedValueOnce(reply(next));
  await act(async () => {
    await result.current.mutate(add, 0);
  });
  expect(result.current.state).toEqual(next);
});

test("订阅更新后，旧表单仍提交原 revision，冲突不能自动重试覆盖", async () => {
  const { result } = await mount();
  const formRevision = stored.revision;
  stored = W.apply(stored, { type: "settings", patch: { theme: "dark" } });
  act(() => changed());
  await waitFor(() => expect(result.current.state).toEqual(stored));
  sendMessage.mockClear().mockResolvedValueOnce({ ok: false, error: "数据已在其他页面更新" });
  await act(async () => {
    await expect(result.current.mutate(add, formRevision)).rejects.toThrow("其他页面");
  });
  const writes = sendMessage.mock.calls
    .map(([message]) => message)
    .filter((message) => message.type === "mutate");
  expect(writes).toEqual([
    { workspace: true, type: "mutate", revision: formRevision, command: add },
  ]);
  expect(result.current.state).toEqual(stored);
  expect(result.current.pending).toBe(false);
});

test("损坏的加载结果显示错误，不发起默认数据迁移或写入", async () => {
  sendMessage.mockResolvedValue({ ok: true, state: false });
  const { result } = renderHook(() => useWorkspace(), { wrapper: StrictMode });
  await waitFor(() => expect(result.current.error).toContain("数据损坏"));
  expect(result.current.state).toBeNull();
  expect(
    sendMessage.mock.calls.every(([message]) => message.type === "load" && !("legacy" in message)),
  ).toBe(true);
});
