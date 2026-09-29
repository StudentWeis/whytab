// 工作台数据模型：纯函数，页面和后台共用；数组顺序就是同目录中的显示顺序。
globalThis.Workspace = (() => {
  const key = "wei-workspace-v2";
  const defaults = {
    theme: "system",
    accent: "#577965",
    background: "",
    overlay: 70,
    blur: 0,
    searchStyle: "full",
    cardStyle: "description",
    gap: 16,
    radius: 14,
    opacity: 95,
    effect: "off",
    intensity: 35,
    engine: "browser",
    suggestions: "off",
  };
  const ranges = {
    overlay: [0, 100],
    blur: [0, 24],
    gap: [8, 32],
    radius: [0, 30],
    opacity: [30, 100],
    intensity: [5, 100],
  };
  const id = () => crypto.randomUUID();
  const copy = (value) => structuredClone(value);
  function url(value) {
    const result = new URL(value);
    if (!["https:", "http:"].includes(result.protocol))
      throw new Error("网址仅支持 http 和 https。");
    return result.href;
  }
  function node(input) {
    const name = String(input.name ?? "").trim();
    if (!name) throw new Error("请填写名称。");
    if (!["site", "folder"].includes(input.type)) throw new Error("未知的入口类型。");
    const result = {
      id: input.id || id(),
      type: input.type,
      name,
      parentId: input.parentId || null,
      size: ["small", "medium", "large"].includes(input.size) ? input.size : "medium",
    };
    if (input.type === "site") {
      Object.assign(result, {
        url: url(input.url),
        description: String(input.description ?? "").trim(),
        icon: input.icon ? url(input.icon) : "",
        pinned: input.pinned === true,
        color: ["ink", "green", "clay", "red", "blue"].includes(input.color) ? input.color : "ink",
      });
    }
    return result;
  }
  function settings(input) {
    const result = { ...defaults, ...input };
    const choices = {
      theme: ["system", "light", "dark"],
      searchStyle: ["full", "simple"],
      cardStyle: ["description", "icons"],
      effect: ["off", "fire", "particles"],
      engine: ["browser", "google", "bing", "duckduckgo"],
      suggestions: ["off", "google"],
    };
    for (const [key, allowed] of Object.entries(choices))
      if (!allowed.includes(result[key])) throw new Error("设置值不正确。");
    if (!/^#[\da-f]{6}$/i.test(result.accent)) throw new Error("主题色不正确。");
    for (const [key, [min, max]] of Object.entries(ranges)) {
      result[key] = Number(result[key]);
      if (!Number.isFinite(result[key]) || result[key] < min || result[key] > max)
        throw new Error("设置超出范围。");
    }
    if (
      typeof result.background !== "string" ||
      result.background.length > 3_000_000 ||
      (result.background &&
        !/^data:image\/(png|jpeg|webp);base64,[a-z\d+/=]+$/i.test(result.background))
    )
      throw new Error("背景请选择不超过 2 MB 的 PNG、JPEG 或 WebP 图片。");
    return Object.fromEntries(Object.keys(defaults).map((key) => [key, result[key]]));
  }
  function validateStoredNode(item) {
    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      typeof item.id !== "string" ||
      !item.id
    )
      throw new Error("工作台数据损坏，未覆盖原数据。");
    const expected = node(item);
    if (Object.keys(expected).some((key) => item[key] !== expected[key]))
      throw new Error("工作台数据损坏，未覆盖原数据。");
  }
  function validate(state) {
    if (
      state?.version !== 2 ||
      !Array.isArray(state.nodes) ||
      !Array.isArray(state.trash) ||
      !Number.isInteger(state.revision)
    )
      throw new Error("工作台数据损坏，未覆盖原数据。");
    const ids = new Set();
    for (const item of state.nodes) {
      validateStoredNode(item);
      if (!item.id || ids.has(item.id)) throw new Error("入口 ID 重复或缺失。");
      ids.add(item.id);
    }
    for (const item of state.nodes) {
      const visited = new Set([item.id]);
      let parent = item.parentId;
      while (parent) {
        const folder = state.nodes.find((n) => n.id === parent && n.type === "folder");
        if (!folder || visited.has(parent)) throw new Error("文件夹层级不正确。");
        visited.add(parent);
        parent = folder.parentId;
      }
    }
    if (!state.settings || typeof state.settings !== "object" || Array.isArray(state.settings))
      throw new Error("工作台数据损坏，未覆盖原数据。");
    const expectedSettings = settings(state.settings);
    if (Object.keys(defaults).some((key) => state.settings[key] !== expectedSettings[key]))
      throw new Error("工作台数据损坏，未覆盖原数据。");
    for (const batch of state.trash) {
      if (!batch.id || !Array.isArray(batch.entries)) throw new Error("回收站数据不正确。");
      for (const entry of batch.entries) validateStoredNode(entry.node);
    }
    return state;
  }
  function migrate(sites, engine) {
    if (!Array.isArray(sites)) throw new Error("旧版入口数据不正确。");
    const state = { version: 2, revision: 0, nodes: [], trash: [], settings: settings({}) };
    if (["google", "bing", "duckduckgo"].includes(engine)) state.settings.engine = engine;
    const groups = new Map();
    for (const site of sites) {
      if (!groups.has(site.group)) {
        const folder = node({ type: "folder", name: site.group || "未分类" });
        groups.set(site.group, folder.id);
        state.nodes.push(folder);
      }
      state.nodes.push(node({ ...site, type: "site", parentId: groups.get(site.group) }));
    }
    return validate(state);
  }
  function descendants(state, ids) {
    const result = new Set(ids);
    let changed = true;
    while (changed) {
      changed = false;
      for (const item of state.nodes)
        if (result.has(item.parentId) && !result.has(item.id)) {
          result.add(item.id);
          changed = true;
        }
    }
    return result;
  }
  function roots(state, ids) {
    const chosen = new Set(ids);
    for (const entryId of chosen)
      if (!state.nodes.some((item) => item.id === entryId)) throw new Error("入口已变化，请重试。");
    return state.nodes.filter(
      (item) =>
        chosen.has(item.id) && !pathIds(state, item.id).some((parent) => chosen.has(parent)),
    );
  }
  function pathIds(state, entryId) {
    const result = [];
    let current = state.nodes.find((item) => item.id === entryId);
    while (current?.parentId) {
      result.unshift(current.parentId);
      current = state.nodes.find((item) => item.id === current.parentId);
    }
    return result;
  }
  function path(state, entryId) {
    return [
      "首页",
      ...pathIds(state, entryId).map(
        (parent) => state.nodes.find((item) => item.id === parent).name,
      ),
    ].join(" / ");
  }
  function target(state, parentId) {
    if (
      parentId !== null &&
      !state.nodes.some((item) => item.id === parentId && item.type === "folder")
    )
      throw new Error("目标文件夹不存在。");
  }
  function move(state, ids, parentId, beforeId) {
    target(state, parentId);
    const entries = roots(state, ids);
    const all = descendants(
      state,
      entries.map((item) => item.id),
    );
    if (all.has(parentId)) throw new Error("不能把文件夹移入自身或子文件夹。");
    if (ids.includes(beforeId)) return;
    const moving = new Set(entries.map((item) => item.id));
    state.nodes = state.nodes.filter((item) => !moving.has(item.id));
    entries.forEach((item) => {
      item.parentId = parentId;
    });
    let index = state.nodes.length;
    if (beforeId) {
      index = state.nodes.findIndex((item) => item.id === beforeId && item.parentId === parentId);
      if (index < 0) throw new Error("排序位置已变化。");
    }
    state.nodes.splice(index, 0, ...entries);
  }
  function importPlan(state, tree, parentId = null) {
    const nodes = [];
    const seen = new Set(
      state.nodes.filter((item) => item.type === "site").map((item) => item.url),
    );
    let duplicates = 0,
      unsupported = 0,
      sites = 0;
    function visit(entry, parent) {
      if (entry.url) {
        let address;
        try {
          address = url(entry.url);
        } catch {
          unsupported++;
          return;
        }
        if (seen.has(address)) {
          duplicates++;
          return;
        }
        seen.add(address);
        sites++;
        nodes.push(
          node({ type: "site", parentId: parent, name: entry.title || address, url: address }),
        );
      } else {
        const folder = node({
          type: "folder",
          name: entry.title || "导入的书签",
          parentId: parent,
        });
        nodes.push(folder);
        for (const child of entry.children ?? []) visit(child, folder.id);
      }
    }
    for (const entry of tree) visit(entry, parentId);
    return { nodes, sites, duplicates, unsupported };
  }
  function apply(source, command) {
    validate(source);
    const state = copy(source);
    const ids = command.ids ?? [];
    switch (command.type) {
      case "add": {
        const entry = node(command.node);
        target(state, entry.parentId);
        state.nodes.push(entry);
        break;
      }
      case "edit": {
        const current = state.nodes.find((item) => item.id === command.id);
        if (!current) throw new Error("入口不存在。");
        const entry = node({ ...current, ...command.patch, id: current.id, type: current.type });
        if (entry.parentId !== current.parentId) move(state, [current.id], entry.parentId);
        state.nodes = state.nodes.map((item) => (item.id === entry.id ? entry : item));
        break;
      }
      case "move":
        move(state, ids, command.parentId ?? null, command.beforeId);
        break;
      case "reorderFavorites": {
        const entries = state.nodes.filter((item) => ids.includes(item.id) && item.pinned);
        if (ids.includes(command.beforeId)) break;
        state.nodes = state.nodes.filter((item) => !entries.some((entry) => entry.id === item.id));
        const index = command.beforeId
          ? state.nodes.findIndex((item) => item.id === command.beforeId && item.pinned)
          : state.nodes.length;
        if (index < 0) throw new Error("排序位置已变化。");
        state.nodes.splice(index, 0, ...entries);
        break;
      }
      case "group": {
        if (!ids.length) throw new Error("请先选择入口。");
        const folder = node({ type: "folder", name: command.name, parentId: command.parentId });
        target(state, folder.parentId);
        state.nodes.push(folder);
        move(state, ids, folder.id);
        break;
      }
      case "resize":
        if (!["small", "medium", "large"].includes(command.size)) throw new Error("尺寸不正确。");
        roots(state, ids);
        state.nodes.forEach((item) => {
          if (ids.includes(item.id)) item.size = command.size;
        });
        break;
      case "delete": {
        const selected = roots(state, ids);
        if (!selected.length) throw new Error("请先选择入口。");
        const removed = descendants(
          state,
          selected.map((item) => item.id),
        );
        const entries = state.nodes.flatMap((item, index) =>
          removed.has(item.id) ? [{ node: item, index }] : [],
        );
        state.trash.unshift({
          id: id(),
          name: selected.map((item) => item.name).join("、"),
          at: Date.now(),
          entries,
        });
        state.nodes = state.nodes.filter((item) => !removed.has(item.id));
        break;
      }
      case "restore": {
        const batch = state.trash.find((item) => item.id === command.id);
        if (!batch) throw new Error("这批入口已恢复。");
        const restored = new Set(batch.entries.map((entry) => entry.node.id));
        for (const entry of [...batch.entries].sort((a, b) => a.index - b.index)) {
          if (state.nodes.some((item) => item.id === entry.node.id))
            throw new Error("恢复 ID 冲突。");
          if (
            entry.node.parentId &&
            !restored.has(entry.node.parentId) &&
            !state.nodes.some((item) => item.id === entry.node.parentId)
          )
            entry.node.parentId = null;
          state.nodes.splice(Math.min(entry.index, state.nodes.length), 0, entry.node);
        }
        state.trash = state.trash.filter((item) => item.id !== command.id);
        break;
      }
      case "import": {
        target(state, command.parentId ?? null);
        state.nodes.push(...importPlan(state, command.tree, command.parentId).nodes);
        break;
      }
      case "settings":
        state.settings = settings({ ...state.settings, ...command.patch });
        break;
      default:
        throw new Error("未知操作。");
    }
    state.revision++;
    return validate(state);
  }
  // 存储与串行化由调用方负责，两种宿主共用迁移和版本冲突规则。
  function request(state, message) {
    if (message.type === "load") {
      if (state === null && message.legacy)
        return { state: migrate(message.legacy, message.engine), write: true };
      return { state, write: false };
    }
    if (message.type !== "mutate") throw new Error("未知请求。");
    if (!state || state.revision !== message.revision)
      throw new Error("数据已在其他页面更新，请关闭对话框后重试。");
    return { state: apply(state, message.command), write: true };
  }
  return {
    key,
    defaults,
    ranges,
    request,
    url,
    node,
    settings,
    validate,
    migrate,
    descendants,
    path,
    pathIds,
    roots,
    importPlan,
    apply,
  };
})();
