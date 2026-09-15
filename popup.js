const W = globalThis.Workspace;
const client = globalThis.workspaceClient;
const form = document.querySelector("#collect");
const status = document.querySelector("#popup-status");
const save = document.querySelector("#save");
let state;
async function load() {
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
  document.documentElement.dataset.theme = state.settings.theme;
  document.documentElement.style.setProperty("--accent", state.settings.accent);
  const folders = form.elements.namedItem("parentId");
  for (const item of state.nodes.filter((item) => item.type === "folder")) {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = `${W.path(state, item.id)} / ${item.name}`;
    folders.append(option);
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const address = W.url(tab?.url);
  const existing = state.nodes.find((item) => item.type === "site" && item.url === address);
  form.elements.namedItem("name").value = existing?.name || tab.title || address;
  form.elements.namedItem("url").value = address;
  folders.value = existing?.parentId || "";
  form.elements.namedItem("pinned").checked = existing?.pinned || false;
  status.textContent = existing ? "已收藏，可修改名称和存放位置。" : "选择位置，保存当前网页。";
  save.disabled = false;
}
form.addEventListener("input", () => {
  if (state) {
    save.disabled = false;
    save.textContent = "保存";
  }
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  save.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(form));
    data.url = W.url(data.url);
    data.parentId ||= null;
    data.pinned = form.elements.namedItem("pinned").checked;
    const existing = state.nodes.find((item) => item.type === "site" && item.url === data.url);
    state = await client.request({
      type: "mutate",
      revision: state.revision,
      command: existing
        ? { type: "edit", id: existing.id, patch: data }
        : { type: "add", node: { type: "site", ...data } },
    });
    status.textContent = "已收藏到工作台。";
    save.textContent = "已保存";
  } catch (error) {
    status.textContent = error.message;
    try {
      state = await client.request({ type: "load" });
    } catch {
      /* 保留错误信息。 */
    }
    save.disabled = false;
  }
});
document
  .querySelector("#open-workspace")
  .addEventListener("click", () =>
    chrome.tabs.create({ url: chrome.runtime.getURL("index.html") }),
  );
load().catch((error) => {
  status.textContent = `无法收藏此页面：${error.message}`;
});
