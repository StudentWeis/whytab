// 扩展由 service worker 串行写入；直接打开 HTML 时使用独立预览存储。
globalThis.workspaceClient = (() => {
  const extension = Boolean(globalThis.chrome?.runtime?.id);
  const W = globalThis.Workspace;
  async function request(message) {
    if (extension) {
      const result = await chrome.runtime.sendMessage({ workspace: true, ...message });
      if (!result?.ok) throw new Error(result?.error || "后台未响应，请重新加载扩展。");
      return result.state;
    }
    const execute = () => {
      const raw = localStorage.getItem(W.key);
      let state = raw === null ? null : W.validate(JSON.parse(raw));
      if (message.type === "load") {
        if (!state && message.legacy) {
          state = W.migrate(message.legacy, message.engine);
          localStorage.setItem(W.key, JSON.stringify(state));
        }
      } else {
        if (!state || state.revision !== message.revision)
          throw new Error("数据已在其他页面更新，请关闭对话框后重试。");
        state = W.apply(state, message.command);
        localStorage.setItem(W.key, JSON.stringify(state));
      }
      return state;
    };
    return navigator.locks ? navigator.locks.request(W.key, execute) : execute();
  }
  function subscribe(callback) {
    if (extension)
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes[W.key]) callback();
      });
    else
      window.addEventListener("storage", (event) => {
        if (event.key === W.key || event.key === null) callback();
      });
  }
  return { extension, request, subscribe };
})();
