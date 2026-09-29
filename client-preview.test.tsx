// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { useWorkspace } from "./client";
import { W } from "./runtime";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test("HTML 预览保留空列表，拒绝旧 revision，保存失败后可重试", async () => {
  const original = W.migrate([]);
  localStorage.setItem(W.key, JSON.stringify(original));
  const { result } = renderHook(() => useWorkspace());
  await waitFor(() => expect(result.current.state).toEqual(original));
  const newer = W.apply(original, { type: "settings", patch: { theme: "dark" } });
  localStorage.setItem(W.key, JSON.stringify(newer));
  const command = { type: "add" as const, node: { type: "folder" as const, name: "new" } };
  await act(async () => {
    await expect(result.current.mutate(command, original.revision)).rejects.toThrow("其他页面");
  });
  expect(JSON.parse(localStorage.getItem(W.key)!)).toEqual(newer);
  const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw new Error("quota");
  });
  await act(async () => {
    await expect(result.current.mutate(command, newer.revision)).rejects.toThrow("quota");
  });
  expect(result.current.state).toEqual(newer);
  expect(result.current.pending).toBe(false);
  expect(JSON.parse(localStorage.getItem(W.key)!)).toEqual(newer);
  write.mockRestore();
  await act(async () => {
    await result.current.mutate(command, newer.revision);
  });
  expect(JSON.parse(localStorage.getItem(W.key)!)).toEqual(result.current.state);
  expect(result.current.state?.nodes).toHaveLength(1);
});

test("HTML 预览不覆盖已有的损坏存储", async () => {
  localStorage.setItem(W.key, "null");
  const write = vi.spyOn(Storage.prototype, "setItem");
  const { result } = renderHook(() => useWorkspace());
  await waitFor(() => expect(result.current.error).toContain("数据损坏"));
  expect(write).not.toHaveBeenCalled();
  expect(localStorage.getItem(W.key)).toBe("null");
});
