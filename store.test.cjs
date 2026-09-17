const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./store.js");
const { read, key } = globalThis.workspaceStore;
const original = { name: "示例", group: "开发", url: "https://example.com", pinned: true };

function memory(raw = null) {
  return {
    getItem: (name) => {
      assert.equal(name, key);
      return raw;
    },
    setItem: () => assert.fail("迁移读取不得写入旧存储"),
    removeItem: () => assert.fail("迁移读取不得删除旧存储"),
  };
}

test("仅在旧数据不存在时读取默认入口，不修改默认数据", () => {
  const sites = read(memory(), [original]);
  assert.equal(sites[0].name, original.name);
  assert.equal(sites[0].icon, "https://example.com/favicon.ico");
  assert.equal(original.icon, undefined);
});

test("保留旧入口内容、顺序、常用状态与显式空列表", () => {
  const saved = [original, { ...original, name: "第二项", pinned: false }];
  const sites = read(memory(JSON.stringify(saved)), []);
  assert.deepEqual(
    sites.map(({ name, pinned }) => ({ name, pinned })),
    [
      { name: "示例", pinned: true },
      { name: "第二项", pinned: false },
    ],
  );
  assert.deepEqual(read(memory("[]"), [original]), []);
});

test("无效旧入口报错，不用默认入口替换", () => {
  for (const patch of [
    { url: "javascript:alert(1)" },
    { url: "不是网址" },
    { icon: "data:text/html,test" },
    { name: " " },
    { group: " " },
    { group: "全部" },
  ]) {
    assert.throws(() => read(memory(JSON.stringify([{ ...original, ...patch }])), [original]));
  }
});

test("损坏数据与读取失败继续报错，不覆盖或删除旧数据", () => {
  for (const raw of ["{", "{}", "[null]"]) {
    assert.throws(() => read(memory(raw), [original]));
  }
  assert.throws(
    () =>
      read(
        {
          getItem() {
            throw new Error("denied");
          },
        },
        [original],
      ),
    /denied/,
  );
});
