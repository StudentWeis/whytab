# whytab

Chromium 新标签页扩展，分支、提交、PR 与合并遵循 [contribution-flow](.agents/skills/contribution-flow/SKILL.md)。文档自然段和列表正文不按列宽硬换行。

## 设计边界

- 数据仅存当前浏览器配置的 `chrome.storage.local`，不写回仓库或跨设备同步；HTML 预览用独立 localStorage。
- 后台串行写入并检查版本，多页面和收藏弹窗的旧表单不得静默覆盖新数据；冲突或保存失败保留输入，不更新已保存状态。
- 迁移保留旧内容、顺序、搜索引擎及空列表，不删旧数据；损坏报错，不用示例覆盖，`sites.js` 仅在无本地数据时提供默认入口。
- 常用与目录入口共享数据，常用排序不改所属目录；回收站按操作批次恢复并保留子项，原目录不存在时恢复到首页。
- 书签导入只读来源，保留层级，跳过重复及不支持的网址；收藏弹窗仅接受 HTTP(S)，同网址更新已有入口。
- 书签和联想权限按用户操作申请；联想默认关闭，忽略过期响应，失败不影响本地或网页搜索；背景图仅存本地，不上传，不加载远程 JavaScript。
- 启动修复仅在启动或安装时处理原生新标签页，不改其他网页或恢复会话；不抢占地址栏初始焦点。
- 外观预览保存后才持久化，取消或 Esc 放弃；后台标签页暂停动效，系统减少动态效果时停用。

## 验证

- 依赖安装用 `npm ci`；静态检查用 `npm run check`；提交钩子由 `hk.pkl` 管理（运行 `hk install` 安装，只读全量检查用 `hk check --all`）。
- 单元测试：根目录运行 `npm test`；持续监听用 `npm run test:watch`。Vite+ 内置 Vitest 复用工作台配置，数据与后台测试运行在 Node 环境，React Hook 测试通过 jsdom 和 React Testing Library 运行。
- 类型与构建：根目录运行 `npm run build`；开发预览用 `npm run dev`，构建预览用 `npm run preview`。HTML 预览不能验证扩展 API。
- 浏览器：`npm run test:browser`，需 `agent-browser` 和 Chromium 或 Chrome for Testing，日常用的品牌版 Chrome 不能用于本测试（原因见「决策」）；可用 `WORKSPACE_CHROMIUM` 覆盖浏览器路径，`WORKSPACE_SCREENSHOT` 指定截图。使用独立临时配置，不连接日常浏览器。回归测试和自动截图必须无头运行，不抢桌面焦点；agent-browser 加载扩展会默认强制有窗口模式，因此启动参数显式传 `--args "--headless=new"`，测试检查 `HeadlessChrome` 标识，不能静默回退到有窗口模式。whytab 无内容脚本；未来加入内容脚本时须重新验证无头兼容性，需要有窗口验收时先征得用户同意。
- 浏览器测试加载真实扩展，但权限许可／拒绝、书签来源、当前网页、网页搜索和联想用测试替身；权限接入仍须真实浏览器验证。
- 联想改动覆盖开关、失败和过期响应；动效改动覆盖系统减少动态效果。
- wei-tools 的安装测试使用临时构建样本和目标目录；本仓库通过浏览器测试验证实际构建产物。

## 决策

- 扩展图标只维护 `icons/logo.svg`，PNG 尺寸由 Vite 构建时生成到忽略的 `dist/`，不在源码目录保存。
- 界面使用 React、TypeScript，开发、构建和单元测试统一使用项目级 Vite+，使用本仓库 package.json、锁文件与 node_modules；TypeScript 严格检查使用 tsc，独立于构建转译，并随根目录 npm run check 执行。纯数据模型、迁移和后台队列仍共用原 JavaScript 模块，`types.ts` 声明前端接口。
- 不使用 React Fast Refresh 插件；JSX/TSX 由 Vite+ 内置转换器处理，自动 JSX runtime 由 tsconfig 声明。
- 构建输出到忽略的 `dist/`，只加载本地脚本；wei-tools 安装器逐文件链接构建产物，浏览器加载目录保持稳定。在 wei-tools 运行 `make chromium-whytab` 构建并安装；`WHYTAB_DIR` 默认 `~/Projects/whytab`，可覆盖。之后在扩展页重新加载。
- 表单保存使用打开时的 revision；订阅更新不能改写编辑基准。React effect 必须清理存储监听、异步请求及动画，兼容开发模式 StrictMode。
- 浏览器测试用 Chrome for Testing，放在 `~/.agent-browser/browsers` 供 `agent-browser` 自动探测：品牌版 Chrome 自 137 起忽略 `--load-extension`，加载不到扩展。`agent-browser install` 下载超时时，改用 curl 取 `chrome-mac-arm64.zip` 再 `ditto -x -k` 解到该目录。
- 保留 `wei-workspace-*` 存储键及已有浏览器加载目录 `wei-tools/chromium/newtab`，避免改名导致数据与扩展身份变化。
