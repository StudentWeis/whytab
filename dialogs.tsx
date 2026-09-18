import { useEffect, useRef, useState } from "react";
import type { ReactNode, SubmitEvent } from "react";
import { extension } from "./client";
import { W, errorMessage } from "./runtime";
import type { Bookmark, Command, Entry, EntryInput, Settings, State } from "./types";

export type DialogState = { revision: number } & (
  | { type: "edit"; item: EntryInput; id?: string }
  | { type: "move" | "group"; ids: string[]; parentId: string | null }
  | { type: "appearance"; settings: Settings }
  | { type: "import"; roots: Bookmark[]; parentId: string | null }
  | { type: "trash" }
);
export type Save = (command: Command, revision: number, message?: string) => Promise<void>;

export function folderChoices(state: State, exclude: string[] = []) {
  const blocked = W.descendants(state, exclude);
  return [
    ["", "首页"],
    ...state.nodes
      .filter((item) => item.type === "folder" && !blocked.has(item.id))
      .map((item) => [item.id, `${W.path(state, item.id)} / ${item.name}`]),
  ];
}
export function Options({ choices }: { choices: string[][] }) {
  return choices.map(([value, text]) => (
    <option key={value} value={value}>
      {text}
    </option>
  ));
}
export const engines = [
  ["browser", "跟随浏览器"],
  ["google", "Google"],
  ["bing", "Bing"],
  ["duckduckgo", "DuckDuckGo"],
];

function Modal({
  title,
  children,
  close,
  submit,
  label = "保存",
  drawer = false,
  error: externalError = "",
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  submit: (form: HTMLFormElement) => Promise<void>;
  label?: string;
  drawer?: boolean;
  error?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  async function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError("");
    try {
      await submit(event.currentTarget);
      close();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }
  return (
    <dialog
      ref={ref}
      id="dialog"
      className={drawer ? "drawer" : ""}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        if (pending) event.preventDefault();
        else close();
      }}
    >
      <div id="dialog-content">
        <form className="editor" onSubmit={onSubmit}>
          <h2 id="dialog-title">{title}</h2>
          {children}
          <p id="dialog-error" className="error" role="alert" hidden={!error && !externalError}>
            {error || externalError}
          </p>
          <div className="editor-actions">
            <button type="button" className="action" onClick={close} disabled={pending}>
              取消
            </button>
            <button type="submit" className="action primary" disabled={pending}>
              {pending ? "保存中…" : label}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}

export function Dialog({
  dialog,
  state,
  close,
  save,
  preview,
}: {
  dialog: DialogState;
  state: State;
  close: () => void;
  save: Save;
  preview: (settings: Settings | null) => void;
}) {
  if (dialog.type === "appearance")
    return <AppearanceDialog dialog={dialog} close={close} save={save} preview={preview} />;
  if (dialog.type === "import")
    return <ImportDialog dialog={dialog} state={state} close={close} save={save} />;
  if (dialog.type === "trash") return <TrashDialog state={state} close={close} save={save} />;
  if (dialog.type === "edit") {
    const current = dialog.item;
    return (
      <Modal
        title={`${dialog.id ? "编辑" : "新增"}${current.type === "folder" ? "文件夹" : "网站"}`}
        close={close}
        submit={async (form) => {
          const data = new FormData(form);
          const patch = {
            name: String(data.get("name")),
            parentId: String(data.get("parentId") || "") || null,
            size: String(data.get("size")) as Entry["size"],
            ...(current.type === "site"
              ? {
                  url: String(data.get("url")),
                  description: String(data.get("description")),
                  icon: String(data.get("icon")),
                  color: String(data.get("color")) as EntryInput["color"],
                  pinned: data.has("pinned"),
                }
              : {}),
          };
          await save(
            dialog.id
              ? { type: "edit", id: dialog.id, patch }
              : { type: "add", node: { ...current, ...patch } },
            dialog.revision,
            "已保存收藏。",
          );
        }}
      >
        <label>
          名称
          <input name="name" defaultValue={current.name} required />
        </label>
        {current.type === "site" && (
          <>
            <label>
              网址
              <input name="url" type="url" defaultValue={current.url} required />
            </label>
            <label>
              描述
              <input name="description" defaultValue={current.description} />
            </label>
            <label>
              图标网址（留空使用网站图标）
              <input name="icon" type="url" defaultValue={current.icon} />
            </label>
            <label>
              图标底色
              <select name="color" defaultValue={current.color}>
                <Options
                  choices={[
                    ["ink", "灰绿"],
                    ["green", "绿色"],
                    ["clay", "棕色"],
                    ["red", "红色"],
                    ["blue", "蓝色"],
                  ]}
                />
              </select>
            </label>
            <label className="checkbox">
              常用入口
              <input name="pinned" type="checkbox" defaultChecked={current.pinned} />
            </label>
          </>
        )}
        <label>
          所在文件夹
          <select name="parentId" defaultValue={current.parentId ?? ""}>
            <Options choices={folderChoices(state, dialog.id ? [dialog.id] : [])} />
          </select>
        </label>
        <label>
          卡片尺寸
          <select name="size" defaultValue={current.size}>
            <Options
              choices={[
                ["small", "小"],
                ["medium", "中"],
                ["large", "大"],
              ]}
            />
          </select>
        </label>
      </Modal>
    );
  }
  return (
    <Modal
      title={
        dialog.type === "group" ? "将所选收藏放入新文件夹" : `移动 ${dialog.ids.length} 项收藏`
      }
      label={dialog.type === "group" ? "成组" : "移动"}
      close={close}
      submit={async (form) => {
        const data = new FormData(form);
        await save(
          dialog.type === "group"
            ? {
                type: "group",
                ids: dialog.ids,
                name: String(data.get("name")),
                parentId: dialog.parentId,
              }
            : {
                type: "move",
                ids: dialog.ids,
                parentId: String(data.get("parentId") || "") || null,
              },
          dialog.revision,
        );
      }}
    >
      {dialog.type === "group" ? (
        <label>
          文件夹名称
          <input name="name" required />
        </label>
      ) : (
        <label>
          目标文件夹
          <select name="parentId">
            <Options choices={folderChoices(state, dialog.ids)} />
          </select>
        </label>
      )}
    </Modal>
  );
}

function TrashDialog({ state, close, save }: { state: State; close: () => void; save: Save }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <Modal title="回收站" label="完成" close={close} submit={async () => {}} error={error}>
      <p className="muted">删除的收藏保留在这里。原文件夹已删除时，恢复到首页。</p>
      {!state.trash.length && <p>回收站是空的。</p>}
      {state.trash.map((batch) => (
        <div key={batch.id} className="trash-row">
          <span>
            {batch.name} · {batch.entries.length} 项
          </span>
          <button
            type="button"
            className="action"
            disabled={pending}
            onClick={async () => {
              setPending(true);
              try {
                await save({ type: "restore", id: batch.id }, state.revision, "已恢复收藏。");
                setError("");
              } catch (error) {
                setError(errorMessage(error));
              } finally {
                setPending(false);
              }
            }}
          >
            恢复
          </button>
        </div>
      ))}
    </Modal>
  );
}

function ImportDialog({
  dialog,
  state,
  close,
  save,
}: {
  dialog: Extract<DialogState, { type: "import" }>;
  state: State;
  close: () => void;
  save: Save;
}) {
  const [source, setSource] = useState("all");
  const [target, setTarget] = useState(dialog.parentId ?? "");
  const choices = [["all", "全部浏览器书签"]];
  const entries = new Map<string, Bookmark>();
  function visit(item: Bookmark, path: string[]) {
    if (!item.url) {
      const label = [...path, item.title || "未命名文件夹"];
      const id = item.id!;
      choices.push([id, label.join(" / ")]);
      entries.set(id, item);
      item.children?.forEach((child) => visit(child, label));
    }
  }
  dialog.roots.forEach((item) => visit(item, []));
  const chosen = source === "all" ? dialog.roots : [entries.get(source)!];
  const plan = W.importPlan(state, chosen, target || null);
  return (
    <Modal
      title="导入浏览器书签"
      label="导入"
      close={close}
      submit={async () =>
        save(
          { type: "import", tree: chosen, parentId: target || null },
          dialog.revision,
          "书签已导入。",
        )
      }
    >
      <p className="muted">
        复制到工作台，保留文件夹结构。原书签不受影响；已收藏的相同网址自动跳过。
      </p>
      <label>
        导入目录
        <select name="source" value={source} onChange={(event) => setSource(event.target.value)}>
          <Options choices={choices} />
        </select>
      </label>
      <label>
        存放位置
        <select name="target" value={target} onChange={(event) => setTarget(event.target.value)}>
          <Options choices={folderChoices(state)} />
        </select>
      </label>
      <p>
        将导入 {plan.sites} 个网站、{plan.nodes.length - plan.sites} 个文件夹；跳过{" "}
        {plan.duplicates} 个重复网址、{plan.unsupported} 个不支持的网址。
      </p>
    </Modal>
  );
}

function AppearanceDialog({
  dialog,
  close,
  save,
  preview,
}: {
  dialog: Extract<DialogState, { type: "appearance" }>;
  close: () => void;
  save: Save;
  preview: (settings: Settings | null) => void;
}) {
  const [draft, setDraft] = useState(dialog.settings);
  const [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const imageRequest = useRef(0);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      imageRequest.current++;
    };
  }, []);
  useEffect(() => {
    preview(draft);
    return () => preview(null);
  }, [draft, preview]);
  const update = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setDraft((previous) => ({ ...previous, [key]: value }));
  const select = <K extends "theme" | "searchStyle" | "cardStyle" | "effect" | "engine">(
    label: string,
    key: K,
    choices: string[][],
  ) => (
    <label>
      {label}
      <select
        name={key}
        value={draft[key]}
        onChange={(event) => update(key, event.target.value as Settings[K])}
      >
        <Options choices={choices} />
      </select>
    </label>
  );
  const range = (
    label: string,
    key: "overlay" | "blur" | "gap" | "radius" | "opacity" | "intensity",
    min: number,
    max: number,
  ) => (
    <label>
      {label} · {draft[key]}
      <input
        type="range"
        name={key}
        value={draft[key]}
        min={min}
        max={max}
        onChange={(event) => update(key, Number(event.target.value))}
      />
    </label>
  );
  return (
    <Modal
      title="外观与搜索"
      drawer
      close={close}
      error={error}
      submit={async () => {
        if (reading || requesting) throw new Error("正在读取图片或等待授权，请稍后保存。");
        await save(
          { type: "settings", patch: W.settings(draft) },
          dialog.revision,
          "外观与搜索设置已保存。",
        );
      }}
    >
      {select("明暗", "theme", [
        ["system", "跟随系统"],
        ["light", "浅色"],
        ["dark", "深色"],
      ])}
      <label>
        主题色
        <input
          type="color"
          name="accent"
          value={draft.accent}
          onChange={(event) => update("accent", event.target.value)}
        />
      </label>
      <div className="topbar-actions">
        {[
          ["苔绿", "#577965"],
          ["海蓝", "#507c9b"],
          ["陶土", "#a06e54"],
          ["紫藤", "#82649c"],
        ].map(([name, value]) => (
          <button
            key={name}
            type="button"
            className="action"
            onClick={() => update("accent", value)}
          >
            {name}
          </button>
        ))}
      </div>
      <label>
        背景图片 · PNG / JPEG / WebP，最大 2 MB
        <input
          ref={file}
          name="backgroundFile"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={async (event) => {
            const image = event.target.files?.[0];
            if (!image) return;
            const token = ++imageRequest.current;
            setReading(true);
            try {
              if (
                image.size > 2_000_000 ||
                !["image/png", "image/jpeg", "image/webp"].includes(image.type)
              )
                throw new Error("请选择不超过 2 MB 的 PNG、JPEG 或 WebP 图片。");
              const bitmap = await createImageBitmap(image);
              bitmap.close();
              const background = await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result));
                reader.onerror = () => reject(new Error("图片读取失败。"));
                reader.readAsDataURL(image);
              });
              W.settings({ background });
              if (active.current && token === imageRequest.current) {
                update("background", background);
                setError("");
              }
            } catch (error) {
              if (active.current && token === imageRequest.current) setError(errorMessage(error));
            } finally {
              if (active.current && token === imageRequest.current) setReading(false);
            }
          }}
        />
      </label>
      <button
        type="button"
        className="action"
        onClick={() => {
          imageRequest.current++;
          setReading(false);
          update("background", "");
          if (file.current) file.current.value = "";
        }}
      >
        移除背景图片
      </button>
      {range("背景遮罩", "overlay", 0, 100)}
      {range("背景模糊", "blur", 0, 24)}
      {select("搜索框", "searchStyle", [
        ["full", "完整"],
        ["simple", "简约"],
      ])}
      {select("卡片风格", "cardStyle", [
        ["description", "图标与描述"],
        ["icons", "图标与名称"],
      ])}
      {range("卡片间距", "gap", 8, 32)}
      {range("圆角", "radius", 0, 30)}
      {range("卡片不透明度", "opacity", 30, 100)}
      {select("动态效果", "effect", [
        ["off", "关闭"],
        ["fire", "方格燃烧"],
        ["particles", "浮游粒子"],
      ])}
      {range("效果强度", "intensity", 5, 100)}
      <p className="muted">后台标签页暂停动效；系统开启减少动态效果时停用动效。</p>
      {select("网页搜索", "engine", engines)}
      <label>
        在线搜索联想
        <select
          name="suggestions"
          value={draft.suggestions}
          disabled={requesting}
          onChange={async (event) => {
            if (event.target.value === "off") {
              update("suggestions", "off");
              return;
            }
            setRequesting(true);
            try {
              if (!extension) throw new Error("在线联想需在扩展中开启。");
              const granted = await chrome.permissions.request({
                origins: ["https://suggestqueries.google.com/*"],
              });
              if (!granted) throw new Error("未授权，在线联想保持关闭。");
              if (active.current) {
                update("suggestions", "google");
                setError("");
              }
            } catch (error) {
              if (active.current) {
                update("suggestions", "off");
                setError(errorMessage(error));
              }
            } finally {
              if (active.current) setRequesting(false);
            }
          }}
        >
          <Options
            choices={[
              ["off", "关闭"],
              ["google", "Google"],
            ]}
          />
        </select>
      </label>
      <p className="muted">
        开启后，输入的搜索词会发送给 Google 联想服务。默认关闭；本地收藏搜索不需要联网。
      </p>
    </Modal>
  );
}
