import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import "./model.js";
const W = globalThis.Workspace;
const old = [
  { name: "Alpha", group: "开发", url: "https://alpha.example", pinned: true },
  { name: "Beta", group: "开发", url: "https://beta.example" },
  { name: "Gamma", group: "阅读", url: "https://gamma.example", pinned: true },
];
const find = (state, name) => state.nodes.find((item) => item.name === name);
const apply = (state, command) => W.apply(state, command);

test("旧入口迁移到文件夹，保留常用、顺序、搜索引擎和空列表", () => {
  const state = W.migrate(old, "bing");
  assert.equal(state.settings.engine, "bing");
  assert.equal(state.nodes.filter((item) => item.type === "folder").length, 2);
  assert.equal(find(state, "Alpha").parentId, find(state, "开发").id);
  assert.equal(find(state, "Alpha").pinned, true);
  assert.equal(find(state, "Alpha").url, "https://alpha.example/");
  assert.deepEqual(
    state.nodes.filter((item) => item.parentId === find(state, "开发").id).map((item) => item.name),
    ["Alpha", "Beta"],
  );
  assert.deepEqual(W.migrate([]).nodes, []);
  assert.equal(W.migrate([]).settings.engine, "browser");
});

test("文件夹批量移动和排序不丢失子项，不能形成循环", () => {
  let state = W.migrate(old);
  const dev = find(state, "开发").id;
  const read = find(state, "阅读").id;
  const alpha = find(state, "Alpha").id;
  const beta = find(state, "Beta").id;
  state = apply(state, { type: "move", ids: [beta], parentId: dev, beforeId: alpha });
  assert.deepEqual(
    state.nodes.filter((item) => item.parentId === dev).map((item) => item.id),
    [beta, alpha],
  );
  state = apply(state, { type: "move", ids: [dev, alpha], parentId: read });
  assert.equal(find(state, "开发").parentId, read);
  assert.equal(find(state, "Alpha").parentId, dev);
  assert.throws(() => apply(state, { type: "move", ids: [read], parentId: dev }), /自身或子文件夹/);
  assert.throws(
    () => apply(state, { type: "edit", id: read, patch: { parentId: dev } }),
    /自身或子文件夹/,
  );
  assert.equal(W.path(state, alpha), "首页 / 阅读 / 开发");
});

test("批量成组、尺寸修改和整组删除可以完整恢复", () => {
  let state = W.migrate(old);
  const ids = [find(state, "Alpha").id, find(state, "Gamma").id];
  state = apply(state, { type: "group", ids, name: "常看", parentId: null });
  const folder = find(state, "常看").id;
  state = apply(state, { type: "resize", ids, size: "large" });
  const before = structuredClone(state.nodes);
  state = apply(state, { type: "delete", ids: [folder, ids[0]] });
  assert.equal(state.trash[0].entries.length, 3);
  assert.ok(!state.nodes.some((item) => ids.includes(item.id)));
  state = apply(JSON.parse(JSON.stringify(state)), { type: "restore", id: state.trash[0].id });
  assert.deepEqual(state.nodes, before);
  assert.equal(state.trash.length, 0);
});

test("单项原目录已删除时恢复到首页，随后还可恢复原目录", () => {
  let state = W.migrate(old);
  const alpha = find(state, "Alpha").id;
  state = apply(state, { type: "delete", ids: [alpha] });
  const batch = state.trash[0].id;
  state = apply(state, { type: "delete", ids: [find(state, "开发").id] });
  const folderBatch = state.trash[0].id;
  state = apply(state, { type: "restore", id: batch });
  assert.equal(find(state, "Alpha").parentId, null);
  state = apply(state, { type: "restore", id: folderBatch });
  assert.ok(find(state, "Beta"));
});

test("导入保留层级，跳过已有、批次内重复和不支持的 URL", () => {
  const state = W.migrate(old);
  const tree = [
    {
      title: "导入",
      children: [
        { title: "重复", url: "https://alpha.example/" },
        { title: "新站", url: "https://new.example/" },
        { title: "批次重复", url: "https://new.example/" },
        { title: "脚本", url: "javascript:alert(1)" },
        { title: "子目录", children: [{ title: "另一个", url: "https://other.example/" }] },
      ],
    },
  ];
  const plan = W.importPlan(state, tree);
  assert.equal(plan.sites, 2);
  assert.equal(plan.duplicates, 2);
  assert.equal(plan.unsupported, 1);
  const imported = apply(state, { type: "import", tree, parentId: null });
  assert.equal(W.path(imported, find(imported, "另一个").id), "首页 / 导入 / 子目录");
  assert.equal(state.nodes.length, 5);
});

test("常用入口排序保留所属文件夹", () => {
  let state = W.migrate(old);
  const alpha = find(state, "Alpha"),
    gamma = find(state, "Gamma");
  state = apply(state, { type: "reorderFavorites", ids: [gamma.id], beforeId: alpha.id });
  assert.deepEqual(
    state.nodes.filter((item) => item.pinned).map((item) => item.name),
    ["Gamma", "Alpha"],
  );
  assert.equal(find(state, "Gamma").parentId, gamma.parentId);
});

test("错误操作不改变源数据，样式参数与 URL 在写入前校验", () => {
  const state = W.migrate(old),
    before = structuredClone(state);
  for (const command of [
    { type: "add", node: { type: "site", name: "坏网址", url: "javascript:alert(1)" } },
    { type: "settings", patch: { background: "https://remote.example/a.jpg" } },
    { type: "settings", patch: { background: "data:image/svg+xml;base64,AAAA" } },
    { type: "settings", patch: { gap: 10000 } },
    { type: "settings", patch: { accent: "red; background:red" } },
    { type: "move", ids: [find(state, "开发").id], parentId: "missing" },
    { type: "resize", ids: [find(state, "Alpha").id], size: "giant" },
  ])
    assert.throws(() => apply(state, command));
  assert.deepEqual(state, before);
  const saved = apply(state, {
    type: "settings",
    patch: { theme: "dark", effect: "particles", background: "data:image/png;base64,AAAA" },
  });
  assert.equal(saved.settings.theme, "dark");
});

test("损坏的已存设置和目录归属被拒绝，原数据保持不变", () => {
  const valid = W.migrate(old);
  assert.equal(W.validate(valid), valid);
  const missingSettings = structuredClone(valid);
  delete missingSettings.settings;
  const invalidParent = structuredClone(valid);
  find(invalidParent, "开发").parentId = 0;
  for (const saved of [
    missingSettings,
    { ...valid, settings: null },
    { ...valid, settings: {} },
    invalidParent,
  ]) {
    const before = structuredClone(saved);
    assert.throws(() => W.validate(saved), /数据损坏/);
    assert.deepEqual(saved, before);
  }
});

test("请求共用初始化与版本冲突规则，只在状态变化时要求写入", () => {
  assert.deepEqual(W.request(null, { type: "load" }), { state: null, write: false });
  const initialized = W.request(null, { type: "load", legacy: [], engine: "bing" });
  assert.equal(initialized.write, true);
  const state = initialized.state;
  assert.equal(state.settings.engine, "bing");
  assert.deepEqual(W.request(state, { type: "load", legacy: old }), { state, write: false });
  const message = {
    type: "mutate",
    revision: state.revision,
    command: { type: "add", node: { type: "folder", name: "new" } },
  };
  const next = W.request(state, message);
  assert.equal(next.write, true);
  assert.equal(next.state.nodes.length, 1);
  assert.equal(state.nodes.length, 0);
  assert.throws(() => W.request(next.state, message), /其他页面/);
  assert.throws(() => W.request(null, message), /其他页面/);
  assert.throws(() => W.request(state, { type: "unknown" }), /未知请求/);
});

test("外观数值范围允许端点并拒绝越界值", () => {
  for (const [key, [min, max]] of Object.entries(W.ranges)) {
    assert.equal(W.settings({ [key]: min })[key], min);
    assert.equal(W.settings({ [key]: max })[key], max);
    assert.throws(() => W.settings({ [key]: min - 1 }), /超出范围/);
    assert.throws(() => W.settings({ [key]: max + 1 }), /超出范围/);
  }
});
