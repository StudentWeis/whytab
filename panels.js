globalThis.workspacePanels = (() => {
  const U = globalThis.workspaceUI;
  const W = globalThis.Workspace;
  const client = globalThis.workspaceClient;
  function appearance() {
    const draft = structuredClone(U.state.settings);
    const { form, finish } = U.modal("外观与搜索", true);
    const select = (label, name, choices) => {
      const input = U.field(form, label, name, draft[name], "text", choices);
      input.addEventListener("change", () => {
        draft[name] = input.value;
        U.applyAppearance(draft);
      });
      return input;
    };
    const range = (label, name, min, max) => {
      const input = U.field(form, `${label} · ${draft[name]}`, name, draft[name], "range");
      input.min = min;
      input.max = max;
      input.addEventListener("input", () => {
        draft[name] = Number(input.value);
        input.parentElement.firstChild.textContent = `${label} · ${input.value}`;
        U.applyAppearance(draft);
      });
    };
    select("明暗", "theme", [
      ["system", "跟随系统"],
      ["light", "浅色"],
      ["dark", "深色"],
    ]);
    const accent = U.field(form, "主题色", "accent", draft.accent, "color");
    accent.addEventListener("input", () => {
      draft.accent = accent.value;
      U.applyAppearance(draft);
    });
    const palettes = U.el("div", "topbar-actions");
    for (const [name, value] of [
      ["苔绿", "#577965"],
      ["海蓝", "#507c9b"],
      ["陶土", "#a06e54"],
      ["紫藤", "#82649c"],
    ])
      palettes.append(
        U.button(name, () => {
          accent.value = value;
          draft.accent = value;
          U.applyAppearance(draft);
        }),
      );
    form.append(palettes);
    const file = U.field(
      form,
      "背景图片 · PNG / JPEG / WebP，最大 2 MB",
      "backgroundFile",
      "",
      "file",
    );
    file.accept = "image/png,image/jpeg,image/webp";
    let reading = false;
    file.addEventListener("change", async () => {
      const image = file.files[0];
      if (!image) return;
      reading = true;
      try {
        if (
          image.size > 2_000_000 ||
          !["image/png", "image/jpeg", "image/webp"].includes(image.type)
        )
          throw new Error("请选择不超过 2 MB 的 PNG、JPEG 或 WebP 图片。");
        const bitmap = await createImageBitmap(image);
        bitmap.close();
        draft.background = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error("图片读取失败。"));
          reader.readAsDataURL(image);
        });
        W.settings(draft);
        if (form.isConnected && document.querySelector("#dialog").open) U.applyAppearance(draft);
      } catch (error) {
        U.showError(error);
      } finally {
        reading = false;
      }
    });
    form.append(
      U.button("移除背景图片", () => {
        draft.background = "";
        file.value = "";
        U.applyAppearance(draft);
      }),
    );
    range("背景遮罩", "overlay", 0, 100);
    range("背景模糊", "blur", 0, 24);
    select("搜索框", "searchStyle", [
      ["full", "完整"],
      ["simple", "简约"],
    ]);
    select("卡片风格", "cardStyle", [
      ["description", "图标与描述"],
      ["icons", "图标与名称"],
    ]);
    range("卡片间距", "gap", 8, 32);
    range("圆角", "radius", 0, 30);
    range("卡片不透明度", "opacity", 30, 100);
    select("动态效果", "effect", [
      ["off", "关闭"],
      ["fire", "方格燃烧"],
      ["particles", "浮游粒子"],
    ]);
    range("效果强度", "intensity", 5, 100);
    form.append(U.el("p", "muted", "后台标签页暂停动效；系统开启减少动态效果时停用动效。"));
    select("网页搜索", "engine", [
      ["browser", "跟随浏览器"],
      ["google", "Google"],
      ["bing", "Bing"],
      ["duckduckgo", "DuckDuckGo"],
    ]);
    const suggestions = U.field(form, "在线搜索联想", "suggestions", draft.suggestions, "text", [
      ["off", "关闭"],
      ["google", "Google"],
    ]);
    form.append(
      U.el(
        "p",
        "muted",
        "开启后，输入的搜索词会发送给 Google 联想服务。默认关闭；本地收藏搜索不需要联网。",
      ),
    );
    let requesting = false;
    suggestions.addEventListener("change", async () => {
      if (suggestions.value === "off") {
        draft.suggestions = "off";
        U.clearSuggestions();
        return;
      }
      requesting = true;
      suggestions.disabled = true;
      try {
        if (!client.extension) throw new Error("在线联想需在扩展中开启。");
        const granted = await chrome.permissions.request({
          origins: ["https://suggestqueries.google.com/*"],
        });
        if (!granted) throw new Error("未授权，在线联想保持关闭。");
        draft.suggestions = "google";
      } catch (error) {
        suggestions.value = "off";
        draft.suggestions = "off";
        U.showError(error);
      } finally {
        requesting = false;
        suggestions.disabled = false;
      }
    });
    finish(async () => {
      if (reading || requesting) throw new Error("正在读取图片或等待授权，请稍后保存。");
      const saved = await U.mutate(
        { type: "settings", patch: W.settings(draft) },
        "外观与搜索设置已保存。",
        U.revision,
      );
      if (saved) U.clearSuggestions();
      return saved;
    });
  }
  async function importBookmarks() {
    try {
      if (!client.extension) throw new Error("导入浏览器书签需在扩展中使用。");
      const granted = await chrome.permissions.request({ permissions: ["bookmarks"] });
      if (!granted) throw new Error("未获得书签权限，可以继续手动添加网站。");
      const tree = await chrome.bookmarks.getTree();
      const roots = tree.flatMap((item) => item.children ?? []);
      const choices = [["all", "全部浏览器书签"]];
      const entries = new Map();
      function visit(item, path) {
        if (!item.url) {
          const label = [...path, item.title || "未命名文件夹"];
          choices.push([item.id, label.join(" / ")]);
          entries.set(item.id, item);
          (item.children ?? []).forEach((child) => visit(child, label));
        }
      }
      roots.forEach((item) => visit(item, []));
      const { form, finish } = U.modal("导入浏览器书签");
      form.append(
        U.el(
          "p",
          "muted",
          "复制到工作台，保留文件夹结构。原书签不受影响；已收藏的相同网址自动跳过。",
        ),
      );
      const source = U.field(form, "导入目录", "source", "all", "text", choices);
      const target = U.field(
        form,
        "存放位置",
        "target",
        U.folderId ?? "",
        "text",
        U.folderChoices(),
      );
      const summary = U.el("p");
      form.append(summary);
      const chosen = () => (source.value === "all" ? roots : [entries.get(source.value)]);
      function preview() {
        const plan = W.importPlan(U.state, chosen(), target.value || null);
        summary.textContent = `将导入 ${plan.sites} 个网站、${plan.nodes.length - plan.sites} 个文件夹；跳过 ${plan.duplicates} 个重复网址、${plan.unsupported} 个不支持的网址。`;
      }
      source.addEventListener("change", preview);
      target.addEventListener("change", preview);
      preview();
      finish(
        () =>
          U.mutate(
            { type: "import", tree: chosen(), parentId: target.value || null },
            "书签已导入。",
            U.revision,
          ),
        "导入",
      );
    } catch (error) {
      U.showError(error);
    }
  }
  return { appearance, importBookmarks };
})();
