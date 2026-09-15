const assert = require("node:assert/strict");
const { test } = require("node:test");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
function backend() {
  const values = {};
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
            return structuredClone({ [key]: values[key] });
          },
          async set(patch) {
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
        vm.runInContext(fs.readFileSync(path.join(__dirname, name), "utf8"), context),
      );
  vm.runInContext(fs.readFileSync(path.join(__dirname, "background.js"), "utf8"), context);
  return {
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
