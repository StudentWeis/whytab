const W = globalThis.Workspace;
const client = globalThis.workspaceClient;
const $ = (selector) => document.querySelector(selector);
const icon = globalThis.workspaceIcon;
let state,
  folderId = null,
  managing = false,
  busy = false,
  selected = new Set(),
  visible = [];
let dialogRevision,
  dragging = [],
  dragArea,
  suggestionTimer,
  suggestionRequest;
const dialog = $("#dialog");
function el(tag, className = "", text) {
  const result = document.createElement(tag);
  result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}
function button(text, handler, className = "action") {
  const result = el("button", className, text);
  result.type = "button";
  result.addEventListener("click", handler);
  return result;
}
function announce(text, undoId) {
  const notice = $("#notice");
  notice.replaceChildren(el("span", "", text));
  if (undoId)
    notice.append(
      button("撤销", () => mutate({ type: "restore", id: undoId }, "已恢复删除的收藏。")),
    );
  notice.hidden = !text;
}
function showError(error) {
  const target = dialog.open ? $("#dialog-error") : null;
  if (target) {
    target.textContent = error.message;
    target.hidden = false;
  } else announce(error.message);
}
async function mutate(command, message = "已保存。", revision = state.revision) {
  if (busy) return false;
  busy = true;
  try {
    state = await client.request({ type: "mutate", revision, command });
    selected.clear();
    render();
    announce(message, command.type === "delete" ? state.trash[0]?.id : null);
    return true;
  } catch (error) {
    showError(error);
    try {
      const latest = await client.request({ type: "load" });
      if (latest) {
        state = latest;
        render();
      }
    } catch {
      /* 保留现有页面和输入。 */
    }
    return false;
  } finally {
    busy = false;
  }
}
function breadcrumb(name, id) {
  const control = button(name, () => navigate(id));
  control.addEventListener("dragover", (event) => {
    if (dragging.length && dragArea === "main") {
      event.preventDefault();
      control.classList.add("drop-inside");
    }
  });
  control.addEventListener("dragleave", () => control.classList.remove("drop-inside"));
  control.addEventListener("drop", (event) => {
    event.preventDefault();
    control.classList.remove("drop-inside");
    if (dragging.length && dragArea === "main")
      mutate({ type: "move", ids: dragging, parentId: id });
  });
  return control;
}
function navigate(id) {
  folderId = id;
  selected.clear();
  $("#query").value = "";
  clearSuggestions();
  render();
}
function badge(site) {
  const container = el("span", `site-icon ${site.color || "ink"}`);
  container.setAttribute("aria-hidden", "true");
  const img = el("img");
  img.alt = "";
  img.referrerPolicy = "no-referrer";
  img.loading = "lazy";
  img.addEventListener("error", () => container.replaceChildren(icon("globe")), { once: true });
  img.src = site.icon || new URL("/favicon.ico", site.url).href;
  container.append(img);
  return container;
}
function selectionChanged() {
  $("#selection-count").textContent = selected.size ? `已选 ${selected.size} 项` : "未选择";
  document.querySelectorAll("[data-selection]").forEach((item) => {
    item.disabled = !selected.size;
  });
  document.querySelectorAll(".tile").forEach((tile) => {
    const active = selected.has(tile.dataset.id);
    tile.classList.toggle("selected", active);
    const checkbox = tile.querySelector(".select-item");
    if (checkbox) checkbox.checked = active;
  });
}
function dropKind(event, item) {
  const rect = event.currentTarget.getBoundingClientRect();
  const fraction = (event.clientX - rect.left) / rect.width;
  return item.type === "folder" && fraction > 0.25 && fraction < 0.75
    ? "inside"
    : fraction < 0.5
      ? "before"
      : "after";
}
function clearDrop() {
  document
    .querySelectorAll(".drop-before, .drop-after, .drop-inside")
    .forEach((tile) => tile.classList.remove("drop-before", "drop-after", "drop-inside"));
}
function card(item, area = "main") {
  const tile = el("article", `tile${managing ? " organizing" : ""}`);
  tile.dataset.id = item.id;
  tile.dataset.size = item.size;
  const link =
    item.type === "folder"
      ? button("", () => navigate(item.id), "card-link result")
      : el("a", "card-link result");
  link.draggable = false;
  if (item.type === "site") {
    link.href = item.url;
    link.title = item.url;
    link.append(badge(item));
  } else {
    const preview = el("span", "folder-preview");
    const children = state.nodes.filter((child) => child.parentId === item.id);
    const samples = children.filter((child) => child.type === "site").slice(0, 3);
    preview.append(icon("folder"), ...samples.map(badge));
    link.append(preview);
  }
  link.append(el("strong", "", item.name));
  if (item.type === "folder")
    link.append(
      el("small", "", `${state.nodes.filter((child) => child.parentId === item.id).length} 项收藏`),
    );
  else link.append(el("small", "description", item.description || new URL(item.url).hostname));
  if ($("#query").value.trim()) link.append(el("small", "path", W.path(state, item.id)));
  tile.append(link);
  if (managing) {
    const checkbox = el("input", "select-item");
    checkbox.type = "checkbox";
    checkbox.setAttribute("aria-label", `选择 ${item.name}`);
    checkbox.addEventListener("change", () => {
      checkbox.checked ? selected.add(item.id) : selected.delete(item.id);
      selectionChanged();
    });
    const actions = el("div", "card-actions");
    const edit = button("编辑", () => editItem(item));
    edit.setAttribute("aria-label", `编辑 ${item.name}`);
    const remove = button("删除", () =>
      mutate({ type: "delete", ids: [item.id] }, "已移到回收站。"),
    );
    remove.setAttribute("aria-label", `删除 ${item.name}`);
    actions.append(
      edit,
      button("前移", () => shift(item, -1, area)),
      button("后移", () => shift(item, 1, area)),
      remove,
    );
    tile.append(checkbox, actions);
    tile.draggable = true;
    tile.addEventListener("dragstart", (event) => {
      dragging = selected.has(item.id) ? [...selected] : [item.id];
      dragArea = area;
      event.dataTransfer.setData("application/x-workspace", JSON.stringify(dragging));
      event.dataTransfer.effectAllowed = "move";
      tile.classList.add("dragging");
    });
    tile.addEventListener("dragend", () => {
      tile.classList.remove("dragging");
      dragging = [];
      clearDrop();
    });
    tile.addEventListener("dragover", (event) => {
      if (!dragging.length || dragArea !== area || dragging.includes(item.id)) return;
      event.preventDefault();
      clearDrop();
      const kind =
        area === "favorites"
          ? dropKind(event, item) === "before"
            ? "before"
            : "after"
          : dropKind(event, item);
      tile.classList.add(`drop-${kind}`);
    });
    tile.addEventListener("drop", (event) => {
      event.preventDefault();
      clearDrop();
      if (!dragging.length || dragArea !== area || dragging.includes(item.id)) return;
      const kind = dropKind(event, item);
      if (area === "favorites") {
        const siblings = state.nodes.filter((entry) => entry.pinned);
        const beforeId = kind === "before" ? item.id : siblings[siblings.indexOf(item) + 1]?.id;
        mutate({ type: "reorderFavorites", ids: dragging, beforeId });
      } else if (kind === "inside") mutate({ type: "move", ids: dragging, parentId: item.id });
      else {
        const siblings = state.nodes.filter((entry) => entry.parentId === item.parentId);
        const beforeId = kind === "before" ? item.id : siblings[siblings.indexOf(item) + 1]?.id;
        mutate({ type: "move", ids: dragging, parentId: item.parentId, beforeId });
      }
    });
  }
  return tile;
}
function shift(item, direction, area) {
  const siblings = state.nodes.filter((entry) =>
    area === "favorites" ? entry.pinned : entry.parentId === item.parentId,
  );
  const index = siblings.findIndex((entry) => entry.id === item.id);
  if ((direction < 0 && index === 0) || (direction > 0 && index === siblings.length - 1)) return;
  const beforeId = siblings[index + (direction < 0 ? -1 : 2)]?.id;
  mutate({
    type: area === "favorites" ? "reorderFavorites" : "move",
    ids: [item.id],
    parentId: item.parentId,
    beforeId,
  });
}
function render() {
  if (!state) return;
  if (folderId && !state.nodes.some((item) => item.id === folderId)) folderId = null;
  selected = new Set([...selected].filter((id) => state.nodes.some((item) => item.id === id)));
  if (!dialog.open || !dialog.classList.contains("drawer")) applyAppearance(state.settings);
  $("#engine").value = state.settings.engine;
  $("#manage").textContent = managing ? "完成" : "整理";
  $("#manage").setAttribute("aria-pressed", String(managing));
  $("#organize").hidden = !managing;
  $("#scope-label").hidden = !folderId;
  const crumbs = $("#breadcrumbs");
  crumbs.replaceChildren(breadcrumb("首页", null));
  if (folderId)
    for (const id of [...W.pathIds(state, folderId), folderId]) {
      const folder = state.nodes.find((item) => item.id === id);
      crumbs.append(el("span", "", "/"), breadcrumb(folder.name, folder.id));
    }
  const term = $("#query").value.trim().toLocaleLowerCase();
  const scope =
    folderId && $("#search-scope").value === "folder" ? W.descendants(state, [folderId]) : null;
  visible = state.nodes.filter((item) =>
    term
      ? (!scope || scope.has(item.id)) &&
        item.id !== folderId &&
        `${item.name} ${item.description || ""} ${item.url || ""} ${W.path(state, item.id)}`
          .toLocaleLowerCase()
          .includes(term)
      : item.parentId === folderId,
  );
  const favorites =
    !folderId && !term ? state.nodes.filter((item) => item.type === "site" && item.pinned) : [];
  $("#favorites-section").hidden = !favorites.length;
  $("#favorites").replaceChildren(...favorites.map((item) => card(item, "favorites")));
  $("#cards").replaceChildren(...visible.map((item) => card(item)));
  $("#empty").hidden = visible.length > 0;
  $("#empty").textContent = term
    ? "没有匹配的收藏，按回车搜索网页。"
    : "这里还没有收藏，点击「＋ 网站」或拖入收藏。";
  $("#result-count").textContent = term ? `${visible.length} 个结果` : "";
  $("#trash").textContent = state.trash.length ? `回收站 · ${state.trash.length}` : "回收站";
  selectionChanged();
}
function modal(title, drawer = false) {
  if (dialog.open) dialog.close();
  dialogRevision = state.revision;
  dialog.classList.toggle("drawer", drawer);
  const form = el("form", "editor");
  const heading = el("h2", "", title);
  heading.id = "dialog-title";
  const error = el("p", "error");
  error.id = "dialog-error";
  error.hidden = true;
  error.setAttribute("role", "alert");
  form.append(heading);
  $("#dialog-content").replaceChildren(form);
  return {
    form,
    finish(handler, label = "保存") {
      const actions = el("div", "editor-actions");
      actions.append(button("取消", () => dialog.close()));
      const submit = el("button", "action primary", label);
      submit.type = "submit";
      actions.append(submit);
      form.append(error, actions);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        try {
          if (await handler()) dialog.close();
        } catch (error) {
          showError(error);
        } finally {
          submit.disabled = false;
        }
      });
      dialog.showModal();
    },
  };
}
function field(form, labelText, name, value = "", type = "text", choices) {
  const label = el("label", type === "checkbox" ? "checkbox" : "", labelText);
  const input = el(choices ? "select" : "input");
  input.name = name;
  if (choices)
    for (const [value, text] of choices) {
      const option = el("option", "", text);
      option.value = value;
      input.append(option);
    }
  else input.type = type;
  if (type === "checkbox") input.checked = Boolean(value);
  else input.value = value;
  label.append(input);
  form.append(label);
  return input;
}
function folderChoices(exclude = []) {
  const blocked = W.descendants(state, exclude);
  return [
    ["", "首页"],
    ...state.nodes
      .filter((item) => item.type === "folder" && !blocked.has(item.id))
      .map((item) => [item.id, `${W.path(state, item.id)} / ${item.name}`]),
  ];
}
function editItem(item, type = "site") {
  const current = item ?? { type, parentId: folderId, size: "medium", color: "ink" };
  const { form, finish } = modal(
    `${item ? "编辑" : "新增"}${current.type === "folder" ? "文件夹" : "网站"}`,
  );
  field(form, "名称", "name", current.name).required = true;
  if (current.type === "site") {
    field(form, "网址", "url", current.url, "url").required = true;
    field(form, "描述", "description", current.description);
    field(form, "图标网址（留空使用网站图标）", "icon", current.icon, "url");
    field(form, "图标底色", "color", current.color, "text", [
      ["ink", "灰绿"],
      ["green", "绿色"],
      ["clay", "棕色"],
      ["red", "红色"],
      ["blue", "蓝色"],
    ]);
    field(form, "常用入口", "pinned", current.pinned, "checkbox");
  }
  field(
    form,
    "所在文件夹",
    "parentId",
    current.parentId ?? "",
    "text",
    folderChoices(item ? [item.id] : []),
  );
  field(form, "卡片尺寸", "size", current.size, "text", [
    ["small", "小"],
    ["medium", "中"],
    ["large", "大"],
  ]);
  finish(async () => {
    const data = Object.fromEntries(new FormData(form));
    data.parentId ||= null;
    data.pinned = form.elements.namedItem("pinned")?.checked ?? false;
    return mutate(
      item
        ? { type: "edit", id: item.id, patch: data }
        : { type: "add", node: { ...current, ...data } },
      "已保存收藏。",
      dialogRevision,
    );
  });
}
function moveSelected() {
  const ids = [...selected];
  const { form, finish } = modal(`移动 ${ids.length} 项收藏`);
  const parent = field(form, "目标文件夹", "parentId", "", "text", folderChoices(ids));
  finish(
    () =>
      mutate({ type: "move", ids, parentId: parent.value || null }, "已移动收藏。", dialogRevision),
    "移动",
  );
}
function groupSelected() {
  const ids = [...selected];
  const { form, finish } = modal("将所选收藏放入新文件夹");
  const name = field(form, "文件夹名称", "name");
  name.required = true;
  finish(
    () =>
      mutate(
        { type: "group", ids, name: name.value, parentId: folderId },
        "已创建文件夹。",
        dialogRevision,
      ),
    "成组",
  );
}
function showTrash() {
  const { form, finish } = modal("回收站");
  form.append(el("p", "muted", "删除的收藏保留在这里。原文件夹已删除时，恢复到首页。"));
  if (!state.trash.length) form.append(el("p", "", "回收站是空的。"));
  for (const batch of state.trash) {
    const row = el("div", "trash-row");
    row.append(
      el("span", "", `${batch.name} · ${batch.entries.length} 项`),
      button("恢复", async () => {
        if (await mutate({ type: "restore", id: batch.id }, "已恢复收藏。")) {
          dialog.close();
          showTrash();
        }
      }),
    );
    form.append(row);
  }
  finish(() => true, "完成");
}
function applyAppearance(settings) {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.dataset.search = settings.searchStyle;
  root.dataset.cards = settings.cardStyle;
  root.style.setProperty("--accent", settings.accent);
  root.style.setProperty("--gap", `${settings.gap}px`);
  root.style.setProperty("--radius", `${settings.radius}px`);
  root.style.setProperty("--opacity", `${settings.opacity}%`);
  root.style.setProperty("--overlay", settings.overlay / 100);
  $("#background").style.backgroundImage = settings.background
    ? `url("${settings.background}")`
    : "none";
  $("#background").style.filter = `blur(${settings.blur}px)`;
  globalThis.workspaceEffects?.configure(settings);
}
async function searchWeb(term) {
  if (!term.trim()) return;
  try {
    const engine = $("#engine").value;
    if (engine === "browser") {
      if (!client.extension)
        throw new Error("跟随浏览器搜索需在扩展中使用；预览可选择 Google、Bing 或 DuckDuckGo。");
      await chrome.search.query({ text: term, disposition: "CURRENT_TAB" });
    } else {
      const urls = {
        google: "https://www.google.com/search?q=",
        bing: "https://www.bing.com/search?q=",
        duckduckgo: "https://duckduckgo.com/?q=",
      };
      window.location.assign(urls[engine] + encodeURIComponent(term));
    }
  } catch (error) {
    announce(`搜索未完成：${error.message}`);
  }
}
function clearSuggestions() {
  clearTimeout(suggestionTimer);
  suggestionRequest?.abort();
  $("#suggestions").replaceChildren();
  $("#suggestions").hidden = true;
}
function suggest() {
  clearSuggestions();
  const term = $("#query").value.trim();
  if (!client.extension || state.settings.suggestions !== "google" || term.length < 2) return;
  suggestionTimer = setTimeout(async () => {
    const controller = new AbortController();
    suggestionRequest = controller;
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      if (
        !(await chrome.permissions.contains({ origins: ["https://suggestqueries.google.com/*"] }))
      )
        return;
      const response = await fetch(
        `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(term)}`,
        { signal: controller.signal, credentials: "omit" },
      );
      if (!response.ok) throw new Error("联想服务暂不可用");
      const data = await response.json();
      if (controller.signal.aborted || $("#query").value.trim() !== term) return;
      const items = Array.isArray(data[1])
        ? data[1].filter((item) => typeof item === "string").slice(0, 6)
        : [];
      $("#suggestions").replaceChildren(
        ...items.map((item) => button(item, () => searchWeb(item), "action result")),
      );
      $("#suggestions").hidden = !items.length;
    } catch {
      /* 联想失败不影响本地搜索和网页搜索。 */
    } finally {
      clearTimeout(timeout);
    }
  }, 280);
}
$("#search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  searchWeb($("#query").value);
});
$("#query").addEventListener("input", () => {
  if (!state) return;
  selected.clear();
  render();
  suggest();
});
$("#search-scope").addEventListener("change", () => {
  selected.clear();
  render();
});
$("#engine").addEventListener("change", () => {
  if (state) mutate({ type: "settings", patch: { engine: $("#engine").value } });
});
$("#manage").addEventListener("click", () => {
  if (!state) return;
  managing = !managing;
  selected.clear();
  render();
});
$("#add-site").addEventListener("click", () => {
  if (state) editItem();
});
$("#add-folder").addEventListener("click", () => {
  if (state) editItem(null, "folder");
});
$("#select-all").addEventListener("click", () => {
  selected = new Set(visible.map((item) => item.id));
  selectionChanged();
});
$("#clear-selection").addEventListener("click", () => {
  selected.clear();
  selectionChanged();
});
$("#batch-move").addEventListener("click", moveSelected);
$("#batch-group").addEventListener("click", groupSelected);
$("#batch-delete").addEventListener("click", () =>
  mutate({ type: "delete", ids: [...selected] }, "已移到回收站。"),
);
$("#batch-size").addEventListener("change", (event) => {
  if (event.target.value) mutate({ type: "resize", ids: [...selected], size: event.target.value });
  event.target.value = "";
});
$("#trash").addEventListener("click", () => {
  if (state) showTrash();
});
$("#appearance").addEventListener("click", () => {
  if (state) globalThis.workspacePanels.appearance();
});
$("#import").addEventListener("click", () => {
  if (state) globalThis.workspacePanels.importBookmarks();
});
dialog.addEventListener("close", () => {
  if (state) {
    applyAppearance(state.settings);
    render();
  }
});
document.addEventListener("keydown", (event) => {
  if (!state || dialog.open || event.isComposing || event.altKey || event.metaKey || event.ctrlKey)
    return;
  const editing =
    /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable;
  if (event.key === "/" && !editing) {
    event.preventDefault();
    $("#query").focus();
  }
  if (event.key === "Escape") {
    if ($("#query").value) {
      $("#query").value = "";
      clearSuggestions();
      render();
      $("#query").focus();
    } else if (selected.size) {
      selected.clear();
      selectionChanged();
    } else if (folderId) navigate(state.nodes.find((item) => item.id === folderId).parentId);
  }
  if (!["ArrowDown", "ArrowUp"].includes(event.key) || (editing && event.target !== $("#query")))
    return;
  const links = [...document.querySelectorAll(".result")];
  const index = links.indexOf(document.activeElement);
  if (!links.length || (index < 0 && event.target !== $("#query"))) return;
  event.preventDefault();
  links[
    index < 0
      ? event.key === "ArrowDown"
        ? 0
        : links.length - 1
      : (index + (event.key === "ArrowDown" ? 1 : -1) + links.length) % links.length
  ].focus();
});
for (const slot of document.querySelectorAll("[data-icon]")) {
  const graphic = icon(slot.dataset.icon);
  if (graphic) slot.replaceChildren(graphic);
}
function updateDate() {
  $("#date").textContent = new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(new Date());
}
updateDate();
setInterval(updateDate, 60_000);
async function load() {
  try {
    state = await client.request({ type: "load" });
    if (!state) {
      const legacy = globalThis.workspaceStore
        .create(localStorage, globalThis.WORKSPACE_SITES)
        .read();
      state = await client.request({
        type: "load",
        legacy,
        engine: localStorage.getItem("wei-workspace-engine"),
      });
    }
    render();
  } catch (error) {
    announce(`无法加载工作台：${error.message}`);
  }
}
client.subscribe(async () => {
  if (busy) return;
  try {
    const latest = await client.request({ type: "load" });
    if (!latest || latest.revision === state?.revision) return;
    state = latest;
    render();
    if (dialog.open) announce("其他页面已更新收藏。当前表单保留输入，保存冲突时请关闭后重试。");
  } catch (error) {
    showError(error);
  }
});
globalThis.workspaceUI = {
  el,
  button,
  field,
  modal,
  mutate,
  announce,
  showError,
  folderChoices,
  applyAppearance,
  clearSuggestions,
  get state() {
    return state;
  },
  get folderId() {
    return folderId;
  },
  get revision() {
    return dialogRevision;
  },
};
load();
