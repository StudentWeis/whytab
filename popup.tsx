import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { extension, useWorkspace } from "./client";
import { Options, folderChoices } from "./dialogs";
import { W, errorMessage } from "./runtime";
import type { State } from "./types";
import "./style.css";

function Popup() {
  const { state, error, pending, mutate } = useWorkspace();
  const [base, setBase] = useState<State | null>(null);
  const [values, setValues] = useState({ name: "", url: "", parentId: "", pinned: false });
  const [status, setStatus] = useState("正在读取当前网页…");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!state || base) return;
    let active = true;
    async function load() {
      if (!extension) throw new Error("收藏当前网页需在扩展中使用。");
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const url = W.url(tab?.url ?? "");
      const existing = state!.nodes.find((item) => item.type === "site" && item.url === url);
      if (active) {
        setValues({
          name: existing?.name || tab.title || url,
          url,
          parentId: existing?.parentId || "",
          pinned: existing?.type === "site" && existing.pinned,
        });
        setBase(state);
        setStatus(existing ? "已收藏，可修改名称和存放位置。" : "选择位置，保存当前网页。");
      }
    }
    void load().catch((error) => {
      if (active) setStatus(`无法收藏此页面：${errorMessage(error)}`);
    });
    return () => {
      active = false;
    };
  }, [state, base]);
  useEffect(() => {
    if (state) {
      document.documentElement.dataset.theme = state.settings.theme;
      document.documentElement.style.setProperty("--accent", state.settings.accent);
    }
  }, [state]);
  function update(patch: Partial<typeof values>) {
    setValues((previous) => ({ ...previous, ...patch }));
    setSaved(false);
  }
  return (
    <form
      id="collect"
      className="editor"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!base || pending) return;
        try {
          const patch = { ...values, url: W.url(values.url), parentId: values.parentId || null };
          const existing = base.nodes.find(
            (item) => item.type === "site" && item.url === patch.url,
          );
          const next = await mutate(
            existing
              ? { type: "edit", id: existing.id, patch }
              : { type: "add", node: { type: "site", ...patch } },
            base.revision,
          );
          setBase(next);
          setStatus("已收藏到 whytab。");
          setSaved(true);
        } catch (error) {
          setStatus(errorMessage(error));
        }
      }}
    >
      <h2>收藏到 whytab</h2>
      <p id="popup-status" role="status">
        {error ? `无法收藏此页面：${error}` : status}
      </p>
      <label>
        名称
        <input
          name="name"
          required
          value={values.name}
          onChange={(event) => update({ name: event.target.value })}
        />
      </label>
      <label>
        网址
        <input
          name="url"
          type="url"
          required
          value={values.url}
          onChange={(event) => update({ url: event.target.value })}
        />
      </label>
      <label>
        文件夹
        <select
          name="parentId"
          value={values.parentId}
          onChange={(event) => update({ parentId: event.target.value })}
        >
          <Options choices={base ? folderChoices(base) : [["", "首页"]]} />
        </select>
      </label>
      <label className="checkbox">
        <input
          name="pinned"
          type="checkbox"
          checked={values.pinned}
          onChange={(event) => update({ pinned: event.target.checked })}
        />
        显示在常用入口
      </label>
      <button
        id="save"
        className="action primary"
        type="submit"
        disabled={!base || pending || saved}
      >
        {saved ? "已保存" : pending ? "保存中…" : "收藏"}
      </button>
      <button
        id="open-workspace"
        className="action"
        type="button"
        onClick={() =>
          extension
            ? void chrome.tabs.create({ url: chrome.runtime.getURL("index.html") })
            : window.location.assign("index.html")
        }
      >
        打开 whytab
      </button>
    </form>
  );
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Popup />
  </StrictMode>,
);
