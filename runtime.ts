// 页面与 service worker 复用经过行为测试的模型和迁移代码。
import "./model.js";
import "./store.js";
import "./sites.js";
import type { LegacySite, Model } from "./types";

const runtime = globalThis as unknown as {
  Workspace: Model;
  WORKSPACE_SITES: LegacySite[];
  workspaceStore: { read(storage: Storage, defaults: LegacySite[]): LegacySite[] };
};
export const W = runtime.Workspace;
export const readLegacy = () => runtime.workspaceStore.read(localStorage, runtime.WORKSPACE_SITES);
export const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);
