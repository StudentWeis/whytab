// --load-extension 注册时，冷启动的首个原生新标签页可能已经打开。
// 只在启动/安装时修正这类页面；保留其他网页和会话恢复行为。
const nativeNewTabs = new Set(["chrome://newtab/", "chrome://new-tab-page/"]);

async function repairStartupPage() {
  const tabs = await chrome.tabs.query({});
  await Promise.all(
    tabs
      .filter((tab) => !tab.incognito && nativeNewTabs.has(tab.pendingUrl || tab.url))
      .map(async (tab) => {
        try {
          // 查询后用户可能已经导航或关闭标签页，再检查一次。
          const current = await chrome.tabs.get(tab.id);
          if (nativeNewTabs.has(current.pendingUrl || current.url)) {
            await chrome.tabs.update(tab.id, { url: chrome.runtime.getURL("index.html") });
          }
        } catch (error) {
          console.debug("Startup tab no longer available:", error.message);
        }
      }),
  );
}

chrome.runtime.onInstalled.addListener(repairStartupPage);
chrome.runtime.onStartup.addListener(repairStartupPage);
