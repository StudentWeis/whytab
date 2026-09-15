// 使用独立临时 Chromium 配置；不连接或修改日常浏览器。
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require(process.env.WORKSPACE_PLAYWRIGHT || "playwright");

test(
  "扩展完整交互：迁移、整理、撤销、搜索、外观、导入、收藏与并发",
  { timeout: 120000 },
  async (t) => {
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), "workspace-browser-test-"));
    let context, page;
    t.after(async () => {
      if (process.env.WORKSPACE_SCREENSHOT && page && !page.isClosed()) {
        await page.screenshot({ path: process.env.WORKSPACE_SCREENSHOT, fullPage: true });
        const error = await page.evaluate(() =>
          document.querySelector("#dialog")?.open
            ? document.querySelector("#dialog-error")?.textContent || ""
            : "",
        );
        if (error) t.diagnostic(error);
      }
      await context?.close();
      await fs.rm(profile, { recursive: true, force: true });
    });
    context = await chromium.launchPersistentContext(profile, {
      executablePath:
        process.env.WORKSPACE_CHROMIUM ||
        (process.platform === "darwin"
          ? "/Applications/Chromium.app/Contents/MacOS/Chromium"
          : undefined),
      headless: true,
      ignoreDefaultArgs: ["--disable-extensions"],
      args: [`--disable-extensions-except=${__dirname}`, `--load-extension=${__dirname}`],
      viewport: { width: 1200, height: 950 },
    });
    await context.route(/^https?:/, (route) => route.abort());
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent("serviceworker"));
    const base = worker.url().replace(/\/[^/]+$/, "");
    page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
      if (!localStorage.getItem("test-seeded")) {
        localStorage.setItem(
          "wei-workspace-sites-v1",
          JSON.stringify([
            { name: "Alpha", group: "开发", url: "https://alpha.example/", pinned: true },
            { name: "Beta", group: "开发", url: "https://beta.example/", pinned: true },
          ]),
        );
        localStorage.setItem("test-seeded", "yes");
      }
    });
    await page.goto(`${base}/index.html`);
    await page.waitForSelector("#cards .tile");
    assert.equal(await page.locator("#favorites .tile").count(), 2);
    const read = () => page.evaluate(() => globalThis.workspaceUI.state);
    const waitRevision = async (previous) =>
      page.waitForFunction(
        (revision) => globalThis.workspaceUI.state.revision > revision,
        previous,
      );
    const saveDialog = async (label = "保存") => {
      const revision = (await read()).revision;
      await page.getByRole("dialog").getByRole("button", { name: label, exact: true }).click();
      await waitRevision(revision);
      await page.waitForFunction(() => !document.querySelector("#dialog").open);
    };
    const createFolder = async (name) => {
      await page.locator("#add-folder").click();
      await page.getByRole("dialog").getByLabel("名称", { exact: true }).fill(name);
      await saveDialog();
    };
    await createFolder("测试目录");
    await page.getByRole("button", { name: "整理", exact: true }).click();
    await page
      .locator("#cards")
      .getByRole("button", { name: /^开发/ })
      .click();
    await page.waitForSelector('#cards [data-id] a[href="https://alpha.example/"]');
    // 实际鼠标拖动排序。
    const beforeDrag = (await read()).revision;
    const beta = page
      .locator("#cards .tile")
      .filter({ has: page.locator('a[href="https://beta.example/"]') });
    const alpha = page
      .locator("#cards .tile")
      .filter({ has: page.locator('a[href="https://alpha.example/"]') });
    await beta.dragTo(alpha, { targetPosition: { x: 3, y: 40 } });
    await waitRevision(beforeDrag);
    assert.equal(await page.locator("#cards .card-link strong").first().textContent(), "Beta");
    await page.locator("#select-all").click();
    await page.locator("#batch-size").selectOption("large");
    await page.waitForSelector('#cards .tile[data-size="large"]');
    assert.equal(await page.locator('#cards .tile[data-size="large"]').count(), 2);
    await page.locator("#select-all").click();
    await page.locator("#batch-group").click();
    await page.getByRole("dialog").getByLabel("文件夹名称").fill("组合");
    await saveDialog("成组");
    await page.locator("#cards").getByRole("checkbox", { name: "选择 组合", exact: true }).check();
    let revision = (await read()).revision;
    await page.locator("#batch-delete").click();
    await waitRevision(revision);
    assert.equal(await page.locator("#cards .tile").count(), 0);
    await page.reload();
    await page.waitForFunction(() => globalThis.workspaceUI?.state);
    await page.locator("#trash").click();
    revision = (await read()).revision;
    await page.getByRole("dialog").getByRole("button", { name: "恢复", exact: true }).click();
    await waitRevision(revision);
    await page.getByRole("dialog").getByRole("button", { name: "完成", exact: true }).click();
    assert.equal((await read()).trash.length, 0);
    await page.locator("#query").fill("Alpha");
    assert.equal(await page.locator("#cards .tile").count(), 1);
    assert.match(await page.locator("#cards .path").textContent(), /开发 \/ 组合/);
    await page.locator("#query").press("ArrowDown");
    assert.equal(await page.evaluate(() => document.activeElement.href), "https://alpha.example/");
    await page.keyboard.press("Escape");
    // 表单 Esc 只关闭，不影响目录或搜索。
    await page.locator("#add-site").click();
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").count(), 0);
    // 新增、编辑和跨目录移动。
    await page.locator("#add-site").click();
    await page.getByRole("dialog").getByLabel("名称", { exact: true }).fill("新增网站");
    await page.getByRole("dialog").getByLabel("网址", { exact: true }).fill("https://new.example/");
    await saveDialog();
    await page.locator("#manage").click();
    await page.getByRole("button", { name: "编辑 新增网站", exact: true }).click();
    await page.getByRole("dialog").getByLabel("名称", { exact: true }).fill("修改网站");
    const targetId = (await read()).nodes.find((item) => item.name === "测试目录").id;
    await page.getByRole("dialog").getByLabel("所在文件夹").selectOption(targetId);
    await saveDialog();
    assert.equal((await read()).nodes.find((item) => item.name === "修改网站").parentId, targetId);
    // 外观即时预览、取消回退和保存恢复。
    await page.locator("#appearance").click();
    await page.getByRole("dialog").locator('[name="theme"]').selectOption("dark");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    await page.getByRole("dialog").getByRole("button", { name: "取消", exact: true }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === "system");
    await page.locator("#appearance").click();
    await page.getByRole("dialog").locator('[name="theme"]').selectOption("dark");
    await page.getByRole("dialog").locator('[name="searchStyle"]').selectOption("simple");
    await page.getByRole("dialog").locator('[name="effect"]').selectOption("particles");
    const imageData = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 4;
      canvas.height = 4;
      canvas.getContext("2d").fillRect(0, 0, 4, 4);
      return canvas.toDataURL("image/png").split(",")[1];
    });
    await page
      .getByRole("dialog")
      .getByLabel("背景图片", { exact: false })
      .setInputFiles({
        name: "bg.png",
        mimeType: "image/png",
        buffer: Buffer.from(imageData, "base64"),
      });
    await page.waitForFunction(() =>
      document.querySelector("#background").style.backgroundImage.includes("data:image"),
    );
    await saveDialog();
    await page.reload();
    await page.waitForFunction(() => globalThis.workspaceUI?.state);
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    assert.equal(await page.locator("html").getAttribute("data-search"), "simple");
    assert.ok((await read()).settings.background.startsWith("data:image/png"));
    // 浏览器授权和外部服务在测试中替身；实际导入预览与后台写入仍走生产代码。
    await page.evaluate(() => {
      chrome.permissions.request = async () => false;
    });
    await page.locator("#import").click();
    await page.waitForFunction(() =>
      document.querySelector("#notice").textContent.includes("未获得书签权限"),
    );
    await page.evaluate(() => {
      chrome.permissions.request = async () => true;
      chrome.bookmarks ??= {};
      chrome.bookmarks.getTree = async () => [
        {
          children: [
            {
              id: "import",
              title: "浏览器导入",
              children: [
                { title: "重复", url: "https://alpha.example/" },
                { title: "导入站点", url: "https://import.example/" },
              ],
            },
          ],
        },
      ];
    });
    await page.locator("#import").click();
    await page.waitForSelector("dialog[open]");
    assert.match(await page.getByRole("dialog").textContent(), /跳过 1 个重复网址/);
    await saveDialog("导入");
    assert.ok((await read()).nodes.find((item) => item.name === "导入站点"));
    // 搜索使用浏览器 API；禁用联想时不发送请求。
    await page.evaluate(() => {
      chrome.search.query = async (options) => {
        globalThis.searchCall = options;
      };
    });
    await page.locator("#query").fill("测试搜索");
    await page.locator("#query").press("Enter");
    await page.waitForFunction(() => globalThis.searchCall?.text === "测试搜索");
    assert.equal(await page.evaluate(() => globalThis.searchCall.disposition), "CURRENT_TAB");
    await page.keyboard.press("Escape");
    // 联想只在开启后请求；失败与过期响应不能污染本地结果。
    await page.evaluate(() => {
      chrome.permissions.contains = async () => true;
      globalThis.suggestionCalls = [];
      globalThis.suggestionMode = "ok";
      globalThis.fetch = async (url) => {
        const term = new URL(url).searchParams.get("q");
        globalThis.suggestionCalls.push(term);
        if (globalThis.suggestionMode === "fail") throw new Error("offline");
        if (globalThis.suggestionMode === "pending")
          await new Promise((resolve) => {
            globalThis.finishSuggestion = resolve;
          });
        return { ok: true, json: async () => [term, [`${term} 联想`]] };
      };
    });
    await page.locator("#appearance").click();
    await page.getByRole("dialog").locator('[name="suggestions"]').selectOption("google");
    await saveDialog();
    await page.locator("#query").fill("工作台");
    await page.getByRole("button", { name: "工作台 联想", exact: true }).waitFor();
    await page.locator("#query").press("ArrowDown");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => globalThis.searchCall.text === "工作台 联想");
    await page.evaluate(() => {
      globalThis.suggestionMode = "pending";
    });
    await page.locator("#query").fill("旧词");
    await page.waitForFunction(() => typeof globalThis.finishSuggestion === "function");
    await page.locator("#query").fill("新词");
    await page.evaluate(() => {
      globalThis.suggestionMode = "ok";
      globalThis.finishSuggestion();
    });
    await page.getByRole("button", { name: "新词 联想", exact: true }).waitFor();
    assert.equal(await page.getByRole("button", { name: "旧词 联想", exact: true }).count(), 0);
    await page.evaluate(() => {
      globalThis.suggestionMode = "fail";
    });
    await page.locator("#query").fill("离线");
    await page.waitForFunction(() => globalThis.suggestionCalls.includes("离线"));
    assert.equal(await page.locator("#suggestions").isVisible(), false);
    await page.locator("#query").press("Enter");
    await page.waitForFunction(() => globalThis.searchCall.text === "离线");
    await page.locator("#appearance").click();
    await page.getByRole("dialog").locator('[name="suggestions"]').selectOption("off");
    await saveDialog();
    const calls = await page.evaluate(() => globalThis.suggestionCalls.length);
    await page.locator("#query").fill("关闭联想");
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => globalThis.suggestionCalls.length), calls);
    await page.keyboard.press("Escape");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.waitForFunction(() => {
      const canvas = document.querySelector("#effects");
      return !canvas
        .getContext("2d")
        .getImageData(0, 0, canvas.width, canvas.height)
        .data.some((value) => value);
    });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // 多标签页刷新状态；陈旧表单拒绝覆盖。
    const other = await context.newPage();
    await other.goto(`${base}/index.html`);
    await other.waitForFunction(() => globalThis.workspaceUI?.state);
    await page.locator("#add-folder").click();
    await page.getByRole("dialog").getByLabel("名称", { exact: true }).fill("冲突表单");
    await other.evaluate(() =>
      globalThis.workspaceUI.mutate({ type: "add", node: { type: "folder", name: "另一个页面" } }),
    );
    await page.waitForFunction(() =>
      globalThis.workspaceUI.state.nodes.some((item) => item.name === "另一个页面"),
    );
    await page.getByRole("dialog").getByRole("button", { name: "保存", exact: true }).click();
    await page.waitForSelector("#dialog-error:not([hidden])");
    assert.match(await page.locator("#dialog-error").textContent(), /其他页面/);
    await page.getByRole("dialog").getByRole("button", { name: "取消", exact: true }).click();
    assert.ok(!(await read()).nodes.find((item) => item.name === "冲突表单"));
    // 模拟工具栏弹窗所见的活动网页，真实保存到同一扩展存储。
    const popup = await context.newPage();
    popup.on("pageerror", (error) => errors.push(error.message));
    await popup.addInitScript(() => {
      chrome.tabs.query = async () => [{ url: "https://collected.example/", title: "随手收藏" }];
    });
    await popup.goto(`${base}/popup.html`);
    await popup.waitForFunction(() => !document.querySelector("#save").disabled);
    await popup.locator("#save").click();
    await popup.waitForFunction(
      () => document.querySelector("#popup-status").textContent === "已收藏到工作台。",
    );
    await page.waitForFunction(() =>
      globalThis.workspaceUI.state.nodes.some((item) => item.name === "随手收藏"),
    );
    await popup.locator('[name="name"]').fill("随手收藏已改名");
    await popup.locator("#save").click();
    await page.waitForFunction(() =>
      globalThis.workspaceUI.state.nodes.some((item) => item.name === "随手收藏已改名"),
    );
    assert.equal(
      (await read()).nodes.filter((item) => item.url === "https://collected.example/").length,
      1,
    );
    await page.evaluate(() => globalThis.workspaceUI.announce(""));
    // 移动端不横向溢出，保留截图供本地视觉检查。
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.WORKSPACE_SCREENSHOT)
      await page.screenshot({ path: process.env.WORKSPACE_SCREENSHOT, fullPage: true });
    assert.deepEqual(errors, []);
  },
);
