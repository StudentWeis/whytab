// 使用 agent-browser 和独立临时浏览器配置；不连接日常浏览器。
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { existsSync } = require("node:fs");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const execute = promisify(execFile);

// 只有 Chromium 和 Chrome for Testing 仍接受 --load-extension，品牌版 Chrome 自 137 起忽略它，
// 加载不到扩展；因此这里只探测 Chromium，其余情况交给 agent-browser 自行查找。
function default_browser() {
  if (process.platform !== "darwin") return "";
  const chromium = "/Applications/Chromium.app/Contents/MacOS/Chromium";
  return existsSync(chromium) ? chromium : "";
}

test(
  "React 扩展完整交互：迁移、整理、搜索、外观、导入、收藏与并发",
  { timeout: 240000 },
  async (t) => {
    const temporary = await fs.mkdtemp(path.join(os.tmpdir(), "workspace-browser-"));
    const extension = path.join(__dirname, "dist");
    await fs.access(path.join(extension, "manifest.json"));
    const config = path.join(temporary, "config.json");
    const init = path.join(temporary, "init.js");
    await fs.writeFile(config, "{}");
    await fs.writeFile(
      init,
      `
    if (location.protocol === "chrome-extension:") {
      window.testErrors = [];
      addEventListener("error", event => testErrors.push(event.message));
      addEventListener("unhandledrejection", event => testErrors.push(String(event.reason)));
      if (!localStorage.getItem("test-seeded")) {
        localStorage.setItem("wei-workspace-sites-v1", JSON.stringify([
          {name:"Alpha", group:"开发", url:"https://alpha.example/", pinned:true},
          {name:"Beta", group:"开发", url:"https://beta.example/", pinned:true}
        ]));
        localStorage.setItem("test-seeded", "yes");
      }
      if (location.pathname === "/popup.html") chrome.tabs.query = async () => [{url:"https://collected.example/", title:"随手收藏"}];
    }
  `,
    );
    const name = path.basename(temporary);
    // 每条命令都传相同启动参数，避免 CLI 将后续命令识别为更换浏览器配置。
    const base = [
      "--config",
      config,
      "--session",
      name,
      "--namespace",
      name,
      "--profile",
      path.join(temporary, "profile"),
      "--extension",
      extension,
      // agent-browser 为扩展默认启用有窗口模式；whytab 无内容脚本，显式强制无头。
      "--args",
      "--headless=new",
      "--no-webmcp",
      "--init-script",
      init,
      "--json",
    ];
    const binary = process.env.WORKSPACE_CHROMIUM || default_browser();
    if (binary) base.push("--executable-path", binary);
    async function run(...args) {
      let output;
      try {
        output = await execute("agent-browser", [...base, ...args], {
          timeout: 30000,
          maxBuffer: 4 * 1024 * 1024,
        });
      } catch (error) {
        if (["click", "wait", "mouse"].includes(args[0])) {
          const diagnostic = await execute(
            "agent-browser",
            [
              ...base,
              "eval",
              "JSON.stringify({url:location.href,body:document.body.innerText,errors:globalThis.testErrors})",
            ],
            { timeout: 10000 },
          ).catch(() => null);
          if (diagnostic) t.diagnostic(diagnostic.stdout);
        }
        throw new Error(`${args[0]}: ${error.stdout || error.stderr || error.message}`);
      }
      const result = JSON.parse(output.stdout);
      assert.equal(result.success, true, result.error);
      return result.data;
    }
    async function evaluate(code) {
      return (
        await run("eval", "-b", Buffer.from(`(async () => { ${code} })()`).toString("base64"))
      ).result;
    }
    const read = () =>
      evaluate("return (await chrome.storage.local.get('wei-workspace-v2'))['wei-workspace-v2'];");
    const wait = (expression) => run("wait", "--fn", `Boolean(${expression})`);
    const click = async (selector) => {
      await run("scrollintoview", selector);
      return run("click", selector);
    };
    const fill = (selector, value) => run("fill", selector, value);
    const select = (selector, value) => run("select", selector, value);
    const dialog = "#dialog";
    const saveDialog = async () => {
      const revision = (await read()).revision;
      await click(`${dialog} button[type=submit]`);
      await wait("!document.querySelector('dialog[open]')");
      assert.ok((await read()).revision > revision);
    };
    const createFolder = async (name) => {
      await click("#add-folder");
      await fill(`${dialog} [name=name]`, name);
      await saveDialog();
    };
    let launched = false;
    t.after(async () => {
      if (launched) {
        if (process.env.WORKSPACE_SCREENSHOT)
          await run("screenshot", process.env.WORKSPACE_SCREENSHOT, "--full").catch((error) =>
            t.diagnostic(error.message),
          );
        await run("close");
      }
      await fs.rm(temporary, { recursive: true, force: true });
    });
    launched = true;
    await run("open", "chrome://newtab/");
    assert.match(
      await evaluate("return navigator.userAgent;"),
      /HeadlessChrome\//,
      "回归测试必须无头运行，禁止打开桌面窗口",
    );
    try {
      await wait("document.querySelectorAll('#favorites .tile').length === 2");
    } catch (error) {
      t.diagnostic(
        JSON.stringify(
          await evaluate(
            "return { url: location.href, title: document.title, body: document.body.innerText, errors: globalThis.testErrors };",
          ),
        ),
      );
      throw error;
    }
    await run("network", "route", "https://*", "--abort");
    await run("set", "viewport", "1200", "950");
    const sampleTab = await evaluate(
      "return await chrome.tabs.create({url: 'https://tabs.example/work', active: false});",
    );
    const workspaceTab = (await run("tab", "list")).tabs.find((tab) =>
      tab.url.startsWith("chrome-extension://"),
    );
    await run("tab", workspaceTab.tabId);
    await fill("#query", "tabs.example");
    await wait("document.querySelectorAll('#open-tabs .tab-result').length === 1");
    assert.match(
      await evaluate("return document.querySelector('#open-tabs').textContent;"),
      /tabs.example/,
    );
    await evaluate(`await chrome.tabs.remove(${sampleTab.id});`);
    await wait("document.querySelectorAll('#open-tabs .tab-result').length === 0");
    await run("press", "Escape");
    await wait(
      "document.querySelector('#query').value === '' && document.querySelectorAll('#cards .card-link').length > 0",
    );
    const first = (await run("tab", "list")).tabs.find((tab) => tab.active).tabId;
    const url = await evaluate("return location.href;");
    const popupUrl = new URL("popup.html", url).href;
    assert.equal((await read()).nodes.length, 3);
    assert.ok(await evaluate("return !!localStorage.getItem('wei-workspace-sites-v1');"));
    await createFolder("测试目录");
    await click("#manage");
    await click("#cards .card-link");
    await wait("document.querySelector('#cards a[href=\"https://alpha.example/\"]')");
    const alpha = '#cards .tile:has(a[href="https://alpha.example/"])';
    const beta = '#cards .tile:has(a[href="https://beta.example/"])';
    // 明确落到卡片左半侧，并在目标内移动一次，让浏览器完成 dragover 后再释放。
    const points = await evaluate(
      `return [${JSON.stringify(beta)}, ${JSON.stringify(alpha)}].map(selector => { const r = document.querySelector(selector).getBoundingClientRect(); return {x: Math.round(r.left + r.width * 0.3), y: Math.round(r.top + 60)}; });`,
    );
    await run("mouse", "move", String(points[0].x), String(points[0].y));
    await run("mouse", "down");
    await run("mouse", "move", String(points[1].x), String(points[1].y), "--steps", "20");
    await run("mouse", "move", String(points[1].x + 1), String(points[1].y));
    await run("mouse", "up");
    await wait("document.querySelector('#cards strong').textContent === 'Beta'");
    await click("#select-all");
    await select("#batch-size", "large");
    await wait("document.querySelectorAll('#cards .tile[data-size=large]').length === 2");
    await click("#select-all");
    await click("#batch-group");
    await fill(`${dialog} [name=name]`, "组合");
    await saveDialog();
    await run("check", '#cards [aria-label="选择 组合"]');
    await click("#batch-delete");
    await wait("document.querySelectorAll('#cards .tile').length === 0");
    await run("reload");
    await wait("!document.querySelector('#trash').disabled");
    await click("#trash");
    await click(".trash-row button");
    await wait("document.querySelectorAll('.trash-row').length === 0");
    await click(`${dialog} button[type=submit]`);
    assert.equal((await read()).trash.length, 0);
    await fill("#query", "Alpha");
    assert.equal(await evaluate("return document.querySelectorAll('#cards .tile').length;"), 1);
    assert.match(
      await evaluate("return document.querySelector('#cards .path').textContent;"),
      /开发 \/ 组合/,
    );
    await run("press", "ArrowDown");
    assert.equal(await evaluate("return document.activeElement.href;"), "https://alpha.example/");
    await run("press", "Escape");
    await fill("#query", "测试目录");
    assert.equal(
      await evaluate("return document.querySelector('#cards .tile.featured strong').textContent;"),
      "测试目录",
    );
    await run("press", "Enter");
    assert.equal(
      await evaluate(
        "return document.querySelector('#breadcrumbs > span:last-child button').textContent;",
      ),
      "测试目录",
    );
    await run("press", "Escape");
    await wait("document.querySelectorAll('#breadcrumbs > span').length === 1");
    await run("press", "f");
    await wait("document.querySelector('#cards .key-hint')");
    const folderHint = await evaluate(
      "return [...document.querySelectorAll('#cards .tile')].find(item => item.querySelector('strong').textContent === '测试目录').querySelector('.key-hint').textContent;",
    );
    for (const key of folderHint) await run("press", key);
    assert.equal(
      await evaluate(
        "return document.querySelector('#breadcrumbs > span:last-child button').textContent;",
      ),
      "测试目录",
    );
    await run("press", "Escape");
    await run("press", "?");
    assert.ok(await evaluate("return !!document.querySelector('.keys-panel');"));
    await run("press", "Escape");
    await run("press", "f");
    assert.ok(await evaluate("return !!document.querySelector('.key-hint');"));
    await click("#query");
    await run("press", "a");
    assert.equal(await evaluate("return document.querySelector('#query').value;"), "a");
    assert.equal(await evaluate("return document.querySelector('.key-hint');"), null);
    await fill("#query", "");
    await click("#add-site");
    await run("press", "Escape");
    await wait("!document.querySelector('dialog[open]')");
    await click("#add-site");
    await fill(`${dialog} [name=name]`, "新增网站");
    await fill(`${dialog} [name=url]`, "https://new.example/");
    await saveDialog();
    await click("#manage");
    await click('[aria-label="编辑 新增网站"]');
    await fill(`${dialog} [name=name]`, "修改网站");
    const target = (await read()).nodes.find((item) => item.name === "测试目录").id;
    await select(`${dialog} [name=parentId]`, target);
    await saveDialog();
    assert.equal((await read()).nodes.find((item) => item.name === "修改网站").parentId, target);
    t.diagnostic("迁移、拖拽、批量整理、恢复、搜索和编辑通过");

    await click("#appearance");
    await select('[name="theme"]', "dark");
    await wait("document.documentElement.dataset.theme === 'dark'");
    await click(`${dialog} .editor-actions button[type=button]`);
    await wait("document.documentElement.dataset.theme === 'system'");
    await click("#appearance");
    await select('[name="theme"]', "dark");
    await select('[name="searchStyle"]', "simple");
    await select('[name="effect"]', "particles");
    const image = await evaluate(
      "const canvas=document.createElement('canvas'); canvas.width=4; canvas.height=4; canvas.getContext('2d').fillRect(0,0,4,4); return canvas.toDataURL('image/png').split(',')[1];",
    );
    const imagePath = path.join(temporary, "background.png");
    await fs.writeFile(imagePath, Buffer.from(image, "base64"));
    await run("upload", '[name="backgroundFile"]', imagePath);
    await wait(
      "document.querySelector('#background').style.backgroundImage.includes('data:image')",
    );
    await saveDialog();
    await run("reload");
    await wait("document.documentElement.dataset.theme === 'dark'");
    assert.equal(await evaluate("return document.documentElement.dataset.search;"), "simple");
    assert.ok((await read()).settings.background.startsWith("data:image/png"));
    await evaluate("chrome.permissions.request = async () => false;");
    await click("#import");
    await wait("document.querySelector('#notice').textContent.includes('未获得书签权限')");
    await evaluate(
      `chrome.permissions.request=async()=>true; chrome.bookmarks??={}; chrome.bookmarks.getTree=async()=>[{children:[{id:'import',title:'浏览器导入',children:[{title:'重复',url:'https://alpha.example/'},{title:'导入站点',url:'https://import.example/'}]}]}];`,
    );
    await click("#import");
    await wait("document.querySelector('dialog[open]')?.textContent.includes('跳过 1 个重复网址')");
    await saveDialog();
    assert.ok((await read()).nodes.find((item) => item.name === "导入站点"));

    await evaluate(`chrome.search.query=async(options)=>{window.searchCall=options}; chrome.permissions.contains=async()=>true;
    window.suggestionCalls=[]; window.suggestionMode='ok';
    window.fetch=async(url)=>{const term=new URL(url).searchParams.get('q'); suggestionCalls.push(term);
      if(suggestionMode==='fail') throw new Error('offline');
      if(suggestionMode==='pending') await new Promise(resolve=>{window.finishSuggestion=resolve});
      return {ok:true,json:async()=>[term,[term+' 联想']]};};`);
    await fill("#query", "测试搜索");
    await run("press", "Enter");
    await wait("window.searchCall?.text === '测试搜索'");
    assert.equal(await evaluate("return searchCall.disposition;"), "CURRENT_TAB");
    await fill("#query", "网页按钮");
    await click(".web-search");
    await wait("searchCall.text === '网页按钮'");
    assert.equal(await evaluate("return suggestionCalls.length;"), 0);
    await click("#appearance");
    await select('[name="suggestions"]', "google");
    await wait("!document.querySelector('[name=suggestions]').disabled");
    await saveDialog();
    await fill("#query", "工作台");
    await wait("document.querySelector('#suggestions').textContent.includes('工作台 联想')");
    await run("press", "ArrowDown");
    await run("press", "Enter");
    await wait("searchCall.text === '工作台 联想'");
    await evaluate("suggestionMode='pending';");
    await fill("#query", "旧词");
    await wait("typeof window.finishSuggestion === 'function'");
    await fill("#query", "新词");
    await evaluate("suggestionMode='ok'; finishSuggestion();");
    await wait("document.querySelector('#suggestions').textContent.includes('新词 联想')");
    assert.ok(
      !(await evaluate("return document.querySelector('#suggestions').textContent;")).includes(
        "旧词",
      ),
    );
    await evaluate("suggestionMode='fail';");
    await fill("#query", "离线");
    await wait("suggestionCalls.includes('离线')");
    assert.equal(await evaluate("return document.querySelector('#suggestions').hidden;"), true);
    await run("press", "Enter");
    await wait("searchCall.text === '离线'");
    await click("#appearance");
    await select('[name="suggestions"]', "off");
    await saveDialog();
    const calls = await evaluate("return suggestionCalls.length;");
    await fill("#query", "关闭联想");
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.equal(await evaluate("return suggestionCalls.length;"), calls);
    await run("press", "Escape");
    await run("set", "media", "dark", "reduced-motion");
    await wait(
      "!document.querySelector('#effects').getContext('2d').getImageData(0,0,innerWidth,innerHeight).data.some(value=>value)",
    );
    t.diagnostic("外观预览、图片、持久化、导入、搜索联想和减少动态效果通过");

    await run("tab", "new", url);
    const second = (await run("tab", "list")).tabs.find((tab) => tab.active).tabId;
    await wait("!document.querySelector('#add-folder').disabled");
    await run("tab", first);
    await click("#add-folder");
    await fill(`${dialog} [name=name]`, "冲突表单");
    await run("tab", second);
    await createFolder("另一个页面");
    await run("tab", first);
    await wait("document.querySelector('#cards').textContent.includes('另一个页面')");
    await click(`${dialog} button[type=submit]`);
    await wait("document.querySelector('#dialog-error').textContent.includes('其他页面')");
    assert.equal(
      await evaluate("return document.querySelector('#dialog [name=name]').value;"),
      "冲突表单",
    );
    await click(`${dialog} .editor-actions button[type=button]`);
    assert.ok(!(await read()).nodes.find((item) => item.name === "冲突表单"));
    await run("tab", "new", popupUrl);
    const popup = (await run("tab", "list")).tabs.find((tab) => tab.active).tabId;
    await wait("!document.querySelector('#save').disabled");
    await click("#save");
    await wait("document.querySelector('#popup-status').textContent === '已收藏到 whytab。'");
    await fill('[name="name"]', "随手收藏已改名");
    await click("#save");
    await wait("document.querySelector('#save').textContent === '已保存'");
    assert.equal(
      (await read()).nodes.filter((item) => item.url === "https://collected.example/").length,
      1,
    );
    // 收藏弹窗同样使用打开/上次成功保存时的版本，其他页面的修改不能被旧输入覆盖。
    await fill('[name="name"]', "弹窗冲突输入");
    await run("tab", second);
    await createFolder("弹窗期间更新");
    await run("tab", popup);
    await click("#save");
    await wait("document.querySelector('#popup-status').textContent.includes('其他页面')");
    assert.equal(
      await evaluate("return document.querySelector('[name=name]').value;"),
      "弹窗冲突输入",
    );
    for (const tab of [popup, second, first]) {
      await run("tab", tab);
      assert.deepEqual(await evaluate("return testErrors;"), []);
    }
    await wait("document.querySelector('#cards').textContent.includes('随手收藏已改名')");
    await run("set", "viewport", "390", "844");
    assert.ok(await evaluate("return document.documentElement.scrollWidth <= innerWidth;"));
    t.diagnostic("跨标签页同步、主界面及弹窗冲突保护、窄屏与页面错误检查通过");
  },
);
