const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./store.js");
const { create, key } = globalThis.workspaceStore;
const original = { name: "示例", group: "开发", url: "https://example.com", pinned: true };

function memory() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test("新增、编辑、删除在重新加载后保留，包括空列表", () => {
  const storage = memory();
  const store = create(storage, [original]);
  const sites = store.read();
  assert.equal(sites.length, 1);
  store.save([...sites, { ...original, name: "新入口", group: "新分组" }]);
  const reload = create(storage, [original]);
  const saved = reload.read();
  assert.equal(saved[1].name, "新入口");
  assert.equal(saved[1].icon, "https://example.com/favicon.ico");
  saved[0] = { ...saved[0], name: "改名", pinned: false };
  reload.save(saved);
  assert.equal(create(storage, []).read()[0].pinned, false);
  assert.equal(create(storage, []).read()[0].name, "改名");
  reload.save([]);
  assert.deepEqual(create(storage, [original]).read(), []);
  assert.equal(original.name, "示例");
});

test("拒绝无效入口并保留原有数据", () => {
  const storage = memory();
  const store = create(storage, [original]);
  store.save(store.read());
  const before = storage.getItem(key);
  for (const patch of [
    { url: "javascript:alert(1)" },
    { url: "不是网址" },
    { icon: "data:text/html,test" },
    { name: " " },
    { group: " " },
    { group: "全部" },
  ]) {
    assert.throws(() => store.save([{ ...original, ...patch }]));
    assert.equal(storage.getItem(key), before);
  }
});

test("损坏数据不会被默认入口覆盖", () => {
  for (const raw of ["{", "{}", "[null]"]) {
    const storage = memory();
    storage.setItem(key, raw);
    const store = create(storage, [original]);
    assert.throws(() => store.read());
    assert.throws(() => store.save([original]));
    assert.equal(storage.getItem(key), raw);
  }
});

test("存储写入失败后可重试，旧数据仍保留", () => {
  const storage = memory();
  const store = create(storage, [original]);
  store.save(store.read());
  const before = storage.getItem(key);
  const setItem = storage.setItem;
  storage.setItem = () => {
    throw new Error("quota");
  };
  assert.throws(() => store.save([]), /quota/);
  assert.equal(storage.getItem(key), before);
  storage.setItem = setItem;
  assert.deepEqual(store.save([]), []);
});

test("标签页间不覆盖旧快照，重新读取后可继续保存", () => {
  const storage = memory();
  const first = create(storage, [original]);
  const second = create(storage, [original]);
  first.read();
  second.read();
  first.save([{ ...original, name: "其他标签页的修改" }]);
  assert.throws(() => second.save([]), /其他标签页/);
  assert.equal(second.read()[0].name, "其他标签页的修改");
  second.save([]);
  assert.deepEqual(first.read(), []);
});
