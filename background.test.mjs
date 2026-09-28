import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
function backend(initial = {}) {
  const values = structuredClone(initial);
  let writes = 0;
  let listener,
    fail = false;
  const context = vm.createContext({
    crypto,
    structuredClone,
    URL,
    console,
    chrome: {
      runtime: {
        id: "test",
        onMessage: {
          addListener(fn) {
            listener = fn;
          },
        },
      },
      storage: {
        local: {
          async get(key) {
            return structuredClone(Object.hasOwn(values, key) ? { [key]: values[key] } : {});
          },
          async set(patch) {
            writes++;
            if (fail) throw new Error("quota");
            Object.assign(values, structuredClone(patch));
          },
        },
      },
    },
  });
  context.importScripts = (...names) =>
    names
      .filter((name) => name !== "startup.js")
      .forEach((name) =>
        vm.runInContext(fs.readFileSync(path.join(import.meta.dirname, name), "utf8"), context),
      );
  vm.runInContext(
    fs.readFileSync(path.join(import.meta.dirname, "background.js"), "utf8"),
    context,
  );
  return {
    snapshot: () => structuredClone(values),
    writes: () => writes,
    request: (message) =>
      new Promise((resolve) => listener({ workspace: true, ...message }, { id: "test" }, resolve)),
    fail: (value) => {
      fail = value;
    },
  };
}

test("后台串行处理并发修改，拒绝旧版本；重启读取不重新迁移", async () => {
  const worker = backend();
  const first = await worker.request({ type: "load", legacy: [] });
  const commands = ["one", "two"].map((name) =>
    worker.request({
      type: "mutate",
      revision: first.state.revision,
      command: { type: "add", node: { type: "folder", name } },
    }),
  );
  const results = await Promise.all(commands);
  assert.equal(results.filter((item) => item.ok).length, 1);
  assert.match(results.find((item) => !item.ok).error, /其他页面/);
  const again = await worker.request({ type: "load", legacy: [] });
  assert.equal(again.state.nodes.length, 1);
});

test("仅在存储键不存在时迁移，缺失数据的只读加载不写入", async () => {
  const worker = backend();
  const empty = await worker.request({ type: "load" });
  assert.equal(empty.ok, true);
  assert.equal(empty.state, null);
  assert.equal(worker.writes(), 0);
  const migrated = await worker.request({ type: "load", legacy: [] });
  assert.equal(migrated.ok, true);
  assert.equal(migrated.state.nodes.length, 0);
  assert.equal(worker.writes(), 1);
  assert.equal((await worker.request({ type: "load", legacy: [] })).ok, true);
  assert.equal(worker.writes(), 1);
});

test("已存在的损坏数据拒绝加载、迁移和修改，保持原值且不尝试写入", async () => {
  const valid = (await backend().request({ type: "load", legacy: [] })).state;
  const missingSettings = { ...valid };
  delete missingSettings.settings;
  const invalidParent = {
    ...valid,
    nodes: [{ id: "hidden", type: "folder", name: "Hidden", parentId: 0, size: "medium" }],
  };
  for (const value of [false, 0, "", null, undefined, {}, [], missingSettings, invalidParent]) {
    const initial = { "wei-workspace-v2": value };
    const worker = backend(initial);
    for (const message of [
      { type: "load" },
      { type: "load", legacy: [] },
      {
        type: "mutate",
        revision: 0,
        command: { type: "add", node: { type: "folder", name: "folder" } },
      },
    ]) {
      const result = await worker.request(message);
      assert.equal(result.ok, false);
      assert.match(result.error, /数据损坏/);
      assert.equal(worker.writes(), 0);
      assert.deepEqual(worker.snapshot(), structuredClone(initial));
    }
  }
});

test("后台写入失败不报告成功，旧数据完整保留且可以重试", async () => {
  const worker = backend();
  await worker.request({ type: "load", legacy: [] });
  worker.fail(true);
  const command = {
    type: "mutate",
    revision: 0,
    command: { type: "add", node: { type: "folder", name: "folder" } },
  };
  assert.equal((await worker.request(command)).ok, false);
  assert.equal((await worker.request({ type: "load" })).state.nodes.length, 0);
  worker.fail(false);
  assert.equal((await worker.request(command)).ok, true);
});
