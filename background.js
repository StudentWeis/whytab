importScripts("model.js", "startup.js");
// 所有窗口的读改写都走同一条队列，防止弹窗与新标签页互相覆盖。
let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message?.workspace || sender.id !== chrome.runtime.id) return;
  const task = queue.then(async () => {
    const W = globalThis.Workspace;
    const stored = await chrome.storage.local.get(W.key);
    const exists = Object.hasOwn(stored, W.key);
    let state = exists ? W.validate(stored[W.key]) : null;
    if (message.type === "load") {
      if (!exists && message.legacy) {
        state = W.migrate(message.legacy, message.engine);
        await chrome.storage.local.set({ [W.key]: state });
      }
    } else if (message.type === "mutate") {
      if (!state || state.revision !== message.revision)
        throw new Error("数据已在其他页面更新，请关闭对话框后重试。");
      state = W.apply(state, message.command);
      await chrome.storage.local.set({ [W.key]: state });
    } else throw new Error("未知请求。");
    return state;
  });
  queue = task.catch(() => {});
  task.then(
    (state) => respond({ ok: true, state }),
    (error) => respond({ ok: false, error: error.message }),
  );
  return true;
});
