# Chromium 工作台

本地新标签页扩展。直接打开 `index.html` 可预览外观和交互；替换新标签页需加载扩展。

## 接入

运行 `make apply CONFIGS=chromium`，将扩展链接到固定目录：

- macOS：`~/Library/Application Support/wei-tools/chromium/newtab`
- Linux：`${XDG_DATA_HOME:-~/.local/share}/wei-tools/chromium/newtab`

首次接入时：

1. 在 Chromium 打开 `chrome://extensions`，开启开发者模式。
2. 点击「加载已解压的扩展程序」，选择上述目录。
3. 新建标签页；若浏览器询问是否保留新标签页变更，选择保留。

Chromium 会在当前用户配置中保留这项扩展。以后运行 `make apply` 会更新链接；修改扩展后在扩展管理页重新加载即可。禁用或移除此扩展可恢复原来的新标签页。

命令行加载扩展时，首个启动页可能早于扩展注册。`startup.js` 在启动和安装时
将已经打开的原生新标签页切到工作台，不修改其他网页或恢复会话。
为识别标签页地址，扩展使用 `tabs` 权限；不收集、存储或发送标签页信息。
后台采用事件驱动的 service worker，不设置常驻轮询。

## 调整

- `sites.js`：网站、分组、图标 URL和常用入口（`pinned`）；当前内容为试用示例。
- 品牌图标直接引用 [Simple Icons CDN](https://github.com/simple-icons/simple-icons#cdn-with-colors)，URL 中指定浅色与深色配色。ChatGPT、少数派引用官方图标地址；加载失败时显示通用图标。
- `icons.js`：界面图标引用 [Lucide](https://lucide.dev/guide/static) 的 `lucide-static@1.45.0` CDN SVG，通过 CSS mask 跟随文字颜色，不加载远程 JavaScript。
- `style.css`：布局与明暗配色，默认跟随系统。
- `newtab.js`：筛选、搜索、日期和键盘交互。

修改后在扩展管理页重新加载扩展，再打开新标签页。搜索引擎选择保存在本地，不写回仓库。

输入文字筛选站点名称、描述、地址和分组；回车使用选定搜索引擎搜索网页。
按 `/` 聚焦搜索，按上下方向键依次选择站点，聚焦站点后回车打开；`Esc` 清空搜索并恢复全部分组。
页面不抢占新标签页地址栏的初始焦点，页面快捷键需在页面获得键盘焦点时使用。
