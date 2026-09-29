importScripts("model.js", "startup.js");
// 所有窗口的读改写都走同一条队列，防止弹窗与新标签页互相覆盖。
let queue = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message?.workspace || sender.id !== chrome.runtime.id) return;
  const task = queue.then(async () => {
    const W = globalThis.Workspace;
    const stored = await chrome.storage.local.get(W.key);
    const current = Object.hasOwn(stored, W.key) ? W.validate(stored[W.key]) : null;
    const { state, write } = W.request(current, message);
    if (write) await chrome.storage.local.set({ [W.key]: state });
    return state;
  });
  queue = task.catch(() => {});
  task.then(
    (state) => respond({ ok: true, state }),
    (error) => respond({ ok: false, error: error.message }),
  );
  return true;
});
