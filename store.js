// 本地入口数据；默认列表仅在尚未保存时使用。
globalThis.workspaceStore = (() => {
  const key = "wei-workspace-sites-v1";
  const colors = ["ink", "green", "clay", "red", "blue"];

  function webUrl(value) {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("网址仅支持 http 或 https。");
    return url.href;
  }

  function normalize(site) {
    const name = String(site.name ?? "").trim();
    const group = String(site.group ?? "").trim();
    if (!name || !group) throw new Error("请填写名称和分组。");
    if (group === "全部") throw new Error("“全部”用于筛选，请换一个分组名称。");
    const url = webUrl(site.url);
    return {
      name,
      group,
      url,
      description: String(site.description ?? "").trim(),
      icon: site.icon ? webUrl(site.icon) : new URL("/favicon.ico", url).href,
      color: colors.includes(site.color) ? site.color : "ink",
      pinned: site.pinned === true,
    };
  }

  function create(storage, defaults) {
    let snapshot;
    function read() {
      const raw = storage.getItem(key);
      const data = raw === null ? defaults : JSON.parse(raw);
      if (!Array.isArray(data)) throw new Error("入口数据格式不正确。");
      const sites = data.map(normalize);
      snapshot = raw;
      return sites;
    }
    function save(sites) {
      if (snapshot === undefined) throw new Error("请先重新加载入口数据。");
      if (storage.getItem(key) !== snapshot)
        throw new Error("其他标签页已修改入口，请刷新后重试。");
      const data = sites.map(normalize);
      const raw = JSON.stringify(data);
      storage.setItem(key, raw);
      snapshot = raw;
      return data;
    }
    return { read, save };
  }
  return { key, normalize, create };
})();
