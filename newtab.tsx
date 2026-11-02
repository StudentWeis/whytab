import { StrictMode, useEffect, useRef, useState } from "react";
import type { DragEvent } from "react";
import { createRoot } from "react-dom/client";
import { useWorkspace, extension } from "./client";
import { Appearance } from "./appearance";
import { Icon } from "./icons";
import { Card, dropKind } from "./cards";
import type { Area, Dragging, Drop } from "./cards";
import { Dialog, engines, Options } from "./dialogs";
import type { DialogState } from "./dialogs";
import { searchWeb, useSuggestions } from "./search";
import { W, errorMessage } from "./runtime";
import type { Command, Engine, Entry, Settings, Size } from "./types";
import "./style.css";

import { focusTab, tabGroup, useOpenTabs } from "./tabs";

const hintKeys = "asdfghjklqwertyuiopzxcvbnm";

function Workbench() {
  const { state, error, pending, mutate } = useWorkspace();
  const { tabs, windowId, error: tabsError } = useOpenTabs();
  const [view, setView] = useState("favorites");
  const [currentWindowOnly, setCurrentWindowOnly] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  function switchTab(tab: chrome.tabs.Tab) {
    void focusTab(tab).catch((error) => setNotice({ text: `切换失败：${errorMessage(error)}` }));
  }
  const [folder, setFolder] = useState<string | null>(null);
  const folderId = state?.nodes.some((item) => item.id === folder && item.type === "folder")
    ? folder
    : null;
  const [query, setQuery] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const [scope, setScope] = useState("folder");
  const [managing, setManaging] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const selected = selection.filter((id) => state?.nodes.some((item) => item.id === id));
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [preview, setPreview] = useState<Settings | null>(null);
  const [notice, setNotice] = useState<{ text: string; undoId?: string }>({ text: "" });
  const [dragging, setDragging] = useState<Dragging | null>(null);
  // 拖放事件可能连续触发；事件数据即时保存，React state 负责拖动外观。
  const dragSession = useRef<Dragging | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [date, setDate] = useState(() => new Date());
  const input = useRef<HTMLInputElement>(null);
  const settings = preview ?? state?.settings ?? W.defaults;
  const suggestions = useSuggestions(
    query.trim(),
    !dialog && state?.settings.suggestions === "google",
  );
  useEffect(() => {
    const timer = setInterval(() => setDate(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);

  function navigate(id: string | null) {
    setFolder(id);
    setSelection([]);
    setQuery("");
    setHint(null);
  }
  function changeQuery(value: string) {
    setQuery(value);
    setSelection([]);
    setHint(null);
  }
  function closeDialog() {
    setDialog(null);
    setPreview(null);
  }
  async function save(command: Command, revision: number, message = "已保存。") {
    const next = await mutate(command, revision);
    setSelection([]);
    setNotice({ text: message, undoId: command.type === "delete" ? next.trash[0]?.id : undefined });
  }
  function act(command: Command, message?: string) {
    if (state)
      void save(command, state.revision, message).catch((error) =>
        setNotice({ text: errorMessage(error) }),
      );
  }
  function search(term: string) {
    void searchWeb(term, state?.settings.engine ?? "browser").catch((error) =>
      setNotice({ text: `搜索未完成：${errorMessage(error)}` }),
    );
  }
  function open(item: Entry) {
    if (item.type === "folder") navigate(item.id);
    else window.location.assign(item.url);
  }
  function edit(item?: Entry, type: "site" | "folder" = "site") {
    if (state)
      setDialog({
        type: "edit",
        revision: state.revision,
        id: item?.id,
        item: item ?? { type, name: "", parentId: folderId, size: "medium", color: "ink" },
      });
  }
  async function importBookmarks() {
    try {
      if (!extension) throw new Error("导入浏览器书签需在扩展中使用。");
      const granted = await chrome.permissions.request({ permissions: ["bookmarks"] });
      if (!granted) throw new Error("未获得书签权限，可以继续手动添加网站。");
      const tree = await chrome.bookmarks.getTree();
      if (state)
        setDialog({
          type: "import",
          revision: state.revision,
          roots: tree.flatMap((item) => item.children ?? []),
          parentId: folderId,
        });
    } catch (error) {
      setNotice({ text: errorMessage(error) });
    }
  }

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (!state || dialog || event.isComposing || event.altKey || event.metaKey || event.ctrlKey)
        return;
      const target = event.target as HTMLElement;
      const editing = /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable;
      if (hint !== null) {
        if (editing) {
          setHint(null);
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          setHint(null);
        } else if (/^[a-z]$/i.test(event.key)) {
          event.preventDefault();
          const next = hint + event.key.toLowerCase();
          const match = hintTargets.find((item) => item.key === next);
          if (match) open(match.item);
          else if (hintTargets.some((item) => item.key.startsWith(next))) setHint(next);
          else setHint("");
          if (match) setHint(null);
        }
        return;
      }
      if (!editing && event.key === "?") {
        event.preventDefault();
        setShowKeys((previous) => !previous);
        return;
      }
      if (
        !editing &&
        !query &&
        view === "favorites" &&
        !managing &&
        event.key.toLowerCase() === "f"
      ) {
        if (hintTargets.length) {
          event.preventDefault();
          setHint("");
        }
        return;
      }
      if (event.key === "/" && !editing) {
        event.preventDefault();
        input.current?.focus();
        return;
      }
      if (event.key === "Escape") {
        if (showKeys) setShowKeys(false);
        else if (query) {
          changeQuery("");
          input.current?.focus();
        } else if (selected.length) setSelection([]);
        else if (folderId) {
          navigate(state.nodes.find((item) => item.id === folderId)?.parentId ?? null);
          input.current?.blur();
        }
        return;
      }
      if (event.key === "Backspace" && !editing && folderId) {
        event.preventDefault();
        navigate(state.nodes.find((item) => item.id === folderId)?.parentId ?? null);
        return;
      }
      if (!["ArrowDown", "ArrowUp"].includes(event.key) || (editing && target !== input.current))
        return;
      const links = query.trim()
        ? [
            ...document.querySelectorAll<HTMLElement>("#open-tabs .result"),
            ...document.querySelectorAll<HTMLElement>("#cards .result"),
            ...document.querySelectorAll<HTMLElement>("#suggestions .result"),
          ]
        : view === "tabs"
          ? [...document.querySelectorAll<HTMLElement>("#open-tabs .result")]
          : [
              ...document.querySelectorAll<HTMLElement>("#favorites .result"),
              ...document.querySelectorAll<HTMLElement>("#cards .result"),
            ];
      const index = links.indexOf(document.activeElement as HTMLElement);
      if (!links.length || (index < 0 && target !== input.current)) return;
      event.preventDefault();
      links[
        index < 0
          ? event.key === "ArrowDown"
            ? 0
            : links.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + links.length) % links.length
      ].focus();
    }
    document.addEventListener("keydown", keyboard);
    return () => document.removeEventListener("keydown", keyboard);
  }, [state, dialog, query, selected, folderId, hint, showKeys, managing, view, tabs]);

  const term = query.trim().toLocaleLowerCase();
  const matchingTabs = tabs.filter(
    (tab) =>
      (!currentWindowOnly || tab.windowId === windowId) &&
      (!term || `${tab.title ?? ""} ${tab.url ?? ""}`.toLocaleLowerCase().includes(term)),
  );
  const groups = new Map<string, chrome.tabs.Tab[]>();
  matchingTabs.forEach((tab) => {
    const host = tabGroup(tab);
    groups.set(host, [...(groups.get(host) ?? []), tab]);
  });
  const scopeIds =
    state && folderId && scope === "folder" ? W.descendants(state, [folderId]) : null;
  const visible =
    state?.nodes.filter((item) =>
      term
        ? (!scopeIds || scopeIds.has(item.id)) &&
          item.id !== folderId &&
          `${item.name} ${item.type === "site" ? `${item.description} ${item.url}` : ""} ${W.path(state, item.id)}`
            .toLocaleLowerCase()
            .includes(term)
        : item.parentId === folderId,
    ) ?? [];
  if (term)
    visible.sort((left, right) => {
      const rank = (item: Entry) => {
        const name = item.name.toLocaleLowerCase();
        const host = item.type === "site" ? new URL(item.url).hostname.toLocaleLowerCase() : "";
        if (name === term || host === term) return 0;
        if (name.startsWith(term)) return 1;
        if (host.startsWith(term)) return 2;
        if (name.includes(term)) return 3;
        return 4;
      };
      return rank(left) - rank(right);
    });
  const favorites =
    state && !folderId && !term
      ? state.nodes.filter((item) => item.type === "site" && item.pinned)
      : [];
  const hintItems = [...favorites, ...visible];
  const hintWidth = Math.max(
    1,
    Math.ceil(Math.log(Math.max(hintItems.length, 1)) / Math.log(hintKeys.length)),
  );
  const hintTargets = hintItems.map((item, index) => {
    let key = "";
    for (let digit = 0; digit < hintWidth; digit++) {
      key = hintKeys[index % hintKeys.length] + key;
      index = Math.floor(index / hintKeys.length);
    }
    return { item, key };
  });
  function siblings(item: Entry, area: Area) {
    return state!.nodes.filter((entry) =>
      area === "favorites"
        ? entry.type === "site" && entry.pinned
        : entry.parentId === item.parentId,
    );
  }
  function shift(item: Entry, direction: number, area: Area) {
    const list = siblings(item, area);
    const index = list.findIndex((entry) => entry.id === item.id);
    if ((direction < 0 && index === 0) || (direction > 0 && index === list.length - 1)) return;
    const beforeId = list[index + (direction < 0 ? -1 : 2)]?.id;
    act(
      area === "favorites"
        ? { type: "reorderFavorites", ids: [item.id], beforeId }
        : { type: "move", ids: [item.id], parentId: item.parentId, beforeId },
    );
  }
  function validDrop(item: Entry, area: Area) {
    const current = dragSession.current;
    return current && current.area === area && !current.ids.includes(item.id);
  }
  function dropped(event: DragEvent, item: Entry, area: Area) {
    event.preventDefault();
    setDrop(null);
    const current = dragSession.current;
    if (!validDrop(item, area) || !current) return;
    const kind = dropKind(event, item);
    const list = siblings(item, area);
    const beforeId = kind === "before" ? item.id : list[list.indexOf(item) + 1]?.id;
    if (area === "favorites") act({ type: "reorderFavorites", ids: current.ids, beforeId });
    else
      act({
        type: "move",
        ids: current.ids,
        parentId: kind === "inside" ? item.id : item.parentId,
        beforeId: kind === "inside" ? undefined : beforeId,
      });
    dragSession.current = null;
    setDragging(null);
  }
  function cards(items: Entry[], area: Area) {
    return items.map((item, index) => (
      <Card
        key={item.id}
        item={item}
        state={state!}
        area={area}
        managing={managing}
        selected={selected.includes(item.id)}
        term={term}
        featured={!!term && area === "main" && index === 0}
        hint={hint !== null ? hintTargets.find((target) => target.item === item)?.key : undefined}
        navigate={navigate}
        toggle={() =>
          setSelection((previous) =>
            previous.includes(item.id)
              ? previous.filter((id) => id !== item.id)
              : [...previous, item.id],
          )
        }
        edit={() => edit(item)}
        remove={() => act({ type: "delete", ids: [item.id] }, "已移到回收站。")}
        shift={(direction) => shift(item, direction, area)}
        dragging={dragging}
        drop={drop}
        startDrag={(event) => {
          if (!managing || pending) {
            event.preventDefault();
            return;
          }
          const ids = selected.includes(item.id) ? selected : [item.id];
          event.dataTransfer.setData("application/x-workspace", JSON.stringify(ids));
          event.dataTransfer.effectAllowed = "move";
          dragSession.current = { ids, area };
          setDragging(dragSession.current);
        }}
        stopDrag={() => {
          dragSession.current = null;
          setDragging(null);
          setDrop(null);
        }}
        dragOver={(event) => {
          if (validDrop(item, area)) {
            event.preventDefault();
            setDrop({ id: item.id, area, kind: dropKind(event, item) });
          }
        }}
        onDrop={(event) => dropped(event, item, area)}
      />
    ));
  }
  const crumbs = [
    { id: null, name: "首页" },
    ...(state && folderId
      ? [...W.pathIds(state, folderId), folderId].map((id) =>
          state.nodes.find((item) => item.id === id)!,
        )
      : []),
  ];
  const message = error ? `无法加载工作台：${error}` : notice.text;
  return (
    <>
      <Appearance settings={settings} />
      <div className="workspace">
        <header className="topbar">
          <a className="brand" href="index.html">
            <Icon name="grid-2x2" />
            whytab
          </a>
          <div className="topbar-actions">
            <span id="date" className="date">
              {new Intl.DateTimeFormat("zh-CN", {
                month: "long",
                day: "numeric",
                weekday: "long",
              }).format(date)}
            </span>
            <button
              id="import"
              type="button"
              className="action"
              disabled={!state || pending}
              onClick={() => void importBookmarks()}
            >
              导入书签
            </button>
            <button
              id="appearance"
              type="button"
              className="action"
              disabled={!state}
              onClick={() =>
                state &&
                setDialog({
                  type: "appearance",
                  revision: state.revision,
                  settings: state.settings,
                })
              }
            >
              外观
            </button>
            <button
              id="trash"
              type="button"
              className="action"
              disabled={!state}
              onClick={() => state && setDialog({ type: "trash", revision: state.revision })}
            >
              回收站{state?.trash.length ? ` · ${state.trash.length}` : ""}
            </button>
            <button
              id="manage"
              type="button"
              className="action"
              aria-pressed={managing}
              disabled={!state}
              onClick={() => {
                setView("favorites");
                setManaging(!managing);
                setSelection([]);
              }}
            >
              {managing ? "完成" : "整理"}
            </button>
          </div>
        </header>
        <main>
          <div id="notice" className="notice" role="status" aria-live="polite" hidden={!message}>
            <span>{message}</span>
            {!error && notice.undoId && (
              <button
                type="button"
                className="action"
                onClick={() => act({ type: "restore", id: notice.undoId! }, "已恢复删除的收藏。")}
              >
                撤销
              </button>
            )}
          </div>
          <div className="intro">
            <div>
              <p className="intro-label">个人工作台</p>
              <h1>{term ? "查找页面" : view === "tabs" ? "继续手头的事" : "快速开始"}</h1>
              <p className="intro-description">
                {view === "tabs"
                  ? "按网站浏览已打开的页面，点击回到原来的位置。"
                  : "常用网站、收藏目录和正在浏览的页面，都在这里。"}
              </p>
            </div>
            <button
              type="button"
              className="keys-toggle"
              aria-expanded={showKeys}
              onClick={() => setShowKeys((previous) => !previous)}
            >
              <kbd>?</kbd> 快捷键
            </button>
          </div>
          <form
            id="search-form"
            className="search"
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              if (term && matchingTabs.length) switchTab(matchingTabs[0]);
              else if (term && visible.length) open(visible[0]);
              else search(query);
            }}
          >
            <Icon name="search" />
            <label className="sr-only" htmlFor="query">
              搜索标签页、收藏或网页
            </label>
            <input
              ref={input}
              id="query"
              type="search"
              onFocus={() => setHint(null)}
              placeholder="搜索标签页、收藏或网址"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="search-help"
              value={query}
              onChange={(event) => changeQuery(event.target.value)}
            />
            <label className="sr-only" htmlFor="engine">
              网页搜索引擎
            </label>
            <select
              id="engine"
              value={state?.settings.engine ?? "browser"}
              disabled={!state || pending}
              onChange={(event) =>
                act({ type: "settings", patch: { engine: event.target.value as Engine } })
              }
            >
              <Options choices={engines} />
            </select>
            <button
              className="action web-search"
              type="button"
              onClick={() => search(query)}
              disabled={!query.trim()}
            >
              搜索网页 <span aria-hidden="true">↗</span>
            </button>
          </form>
          <div className="search-meta">
            <span id="search-help">
              / 搜索 · Enter {term && matchingTabs.length ? "切回首个标签页" : "打开首项"} · ↓↑ 选择
              · f 快速跳转
            </span>
            <label id="scope-label" hidden={!folderId}>
              范围
              <select
                id="search-scope"
                value={scope}
                onChange={(event) => {
                  setScope(event.target.value);
                  setSelection([]);
                }}
              >
                <option value="folder">当前文件夹</option>
                <option value="all">全部收藏</option>
              </select>
            </label>
            <span id="result-count">
              {term ? `${matchingTabs.length} 个标签页 · ${visible.length} 个收藏` : ""}
            </span>
          </div>
          {showKeys && (
            <div className="keys-panel" aria-label="快捷键说明">
              <span>
                <kbd>/</kbd> 搜索收藏
              </span>
              <span>
                <kbd>↓</kbd>
                <kbd>↑</kbd> 选择结果
              </span>
              <span>
                <kbd>Enter</kbd> 打开
              </span>
              <span>
                <kbd>f</kbd> 显示卡片按键
              </span>
              <span>
                <kbd>Esc</kbd> 返回或清除
              </span>
              <span>
                <kbd>⌫</kbd> 返回上级
              </span>
            </div>
          )}
          <div
            id="suggestions"
            className="suggestions"
            aria-label="在线搜索联想"
            hidden={!suggestions.length}
          >
            {suggestions.map((item) => (
              <button
                type="button"
                key={item}
                className="action result"
                onClick={() => search(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="view-bar" aria-label="内容视图">
            <div className="view-switch" role="group" aria-label="切换内容视图">
              <button
                type="button"
                className="action"
                aria-pressed={view === "favorites"}
                onClick={() => {
                  setView("favorites");
                  setHint(null);
                }}
              >
                <Icon name="folder" /> 收藏
              </button>
              <button
                type="button"
                className="action"
                aria-pressed={view === "tabs"}
                onClick={() => {
                  setView("tabs");
                  setHint(null);
                }}
              >
                <Icon name="grid-2x2" /> 已打开 <span className="count-badge">{tabs.length}</span>
              </button>
            </div>
            <span className="view-summary">
              {term
                ? "搜索全部内容"
                : view === "tabs"
                  ? `${new Set(tabs.map(tabGroup)).size} 个网站 · ${new Set(tabs.map((tab) => tab.windowId)).size} 个窗口`
                  : `${state?.nodes.filter((item) => item.type === "site").length ?? 0} 个收藏`}
            </span>
          </div>
          {(view === "tabs" || term) && (
            <section id="open-tabs" aria-label="已打开的标签页">
              <div className="section-heading">
                <h2>
                  {term ? "匹配的标签页" : "按网站浏览"}{" "}
                  <span className="section-count">{matchingTabs.length}</span>
                </h2>
                <label className="window-filter">
                  <input
                    type="checkbox"
                    checked={currentWindowOnly}
                    onChange={(event) => setCurrentWindowOnly(event.target.checked)}
                  />
                  仅当前窗口
                </label>
              </div>
              {!extension && <p className="empty">标签页功能需在 Chrome 扩展中使用。</p>}
              {tabsError && <p role="status">无法读取标签页：{tabsError}</p>}
              {extension && !tabsError && !matchingTabs.length && (
                <p className="empty">{term ? "没有匹配的标签页。" : "没有其他打开的标签页。"}</p>
              )}
              <div className="tab-groups">
                {[...groups].map(([host, items]) => (
                  <article className="tab-group" key={host}>
                    <div className="tab-group-heading">
                      <span className="domain-mark" aria-hidden="true">
                        {host
                          .replace(/^www\./, "")
                          .slice(0, 1)
                          .toUpperCase()}
                      </span>
                      <h3 title={host}>{host}</h3>
                      <span className="count-badge" aria-label={`${items.length} 个标签页`}>
                        {items.length}
                      </span>
                    </div>
                    {(term || expanded.includes(host) ? items : items.slice(0, 8)).map((tab) => (
                      <button
                        type="button"
                        className="tab-result result"
                        key={tab.id}
                        title={tab.url}
                        onClick={() => switchTab(tab)}
                      >
                        <span className="tab-title">
                          <strong>{tab.title || tab.url || "未命名标签页"}</strong>
                          <span className="tab-jump" aria-hidden="true">
                            ↗
                          </span>
                        </span>
                        <span className="tab-address">
                          {tab.url?.replace(/^[a-z-]+:\/\//, "") || "地址不可用"}
                        </span>
                        <span className="tab-status">
                          <span>
                            {tab.windowId === windowId ? "当前窗口" : `窗口 ${tab.windowId}`}
                          </span>
                          {tab.pinned && <span className="status-tag">固定</span>}
                          {tab.audible && <span className="status-tag playing">正在播放</span>}
                          {state?.nodes.some(
                            (item) => item.type === "site" && item.url === tab.url,
                          ) && <span className="status-tag">已收藏</span>}
                        </span>
                      </button>
                    ))}
                    {!term && items.length > 8 && (
                      <button
                        type="button"
                        className="action expand-group"
                        aria-expanded={expanded.includes(host)}
                        onClick={() =>
                          setExpanded((previous) =>
                            previous.includes(host)
                              ? previous.filter((item) => item !== host)
                              : [...previous, host],
                          )
                        }
                      >
                        {expanded.includes(host) ? "收起" : `展开剩余 ${items.length - 8} 页`}
                      </button>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}
          <section
            id="favorites-section"
            aria-labelledby="favorites-title"
            hidden={view !== "favorites" || !favorites.length}
          >
            <div className="section-heading">
              <h2 id="favorites-title">
                常用入口 <span className="section-count">{favorites.length}</span>
              </h2>
            </div>
            <div id="favorites" className="cards favorites">
              {cards(favorites, "favorites")}
            </div>
          </section>
          <section
            className="navigation"
            aria-label="我的收藏"
            hidden={view !== "favorites" && !term}
          >
            <div className="section-heading">
              <nav id="breadcrumbs" aria-label="文件夹路径">
                {crumbs.map((crumb, index) => (
                  <span key={crumb.id ?? "root"}>
                    {index > 0 && <span>/</span>}
                    <button
                      type="button"
                      className={`action${drop?.id === (crumb.id ?? "root") && drop.area === "main" ? " drop-inside" : ""}`}
                      onClick={() => navigate(crumb.id)}
                      onDragOver={(event) => {
                        if (dragSession.current?.area === "main") {
                          event.preventDefault();
                          setDrop({ id: crumb.id ?? "root", area: "main", kind: "inside" });
                        }
                      }}
                      onDragLeave={() => setDrop(null)}
                      onDrop={(event) => {
                        event.preventDefault();
                        setDrop(null);
                        if (dragSession.current?.area === "main")
                          act({ type: "move", ids: dragSession.current.ids, parentId: crumb.id });
                        dragSession.current = null;
                        setDragging(null);
                      }}
                    >
                      {crumb.name}
                    </button>
                  </span>
                ))}
              </nav>
              <div className="topbar-actions">
                <button
                  id="add-site"
                  className="action"
                  type="button"
                  disabled={!state || pending}
                  onClick={() => edit()}
                >
                  ＋ 网站
                </button>
                <button
                  id="add-folder"
                  className="action"
                  type="button"
                  disabled={!state || pending}
                  onClick={() => edit(undefined, "folder")}
                >
                  ＋ 文件夹
                </button>
              </div>
            </div>
            <div id="organize" className="organize" hidden={!managing}>
              <span id="selection-count">
                {selected.length ? `已选 ${selected.length} 项` : "未选择"}
              </span>
              <button
                id="select-all"
                className="action"
                type="button"
                onClick={() => setSelection(visible.map((item) => item.id))}
              >
                全选
              </button>
              <button
                id="clear-selection"
                className="action"
                type="button"
                onClick={() => setSelection([])}
              >
                取消选择
              </button>
              <button
                id="batch-move"
                className="action"
                type="button"
                disabled={!selected.length || pending}
                onClick={() =>
                  state &&
                  setDialog({
                    type: "move",
                    revision: state.revision,
                    ids: selected,
                    parentId: folderId,
                  })
                }
              >
                移入文件夹
              </button>
              <button
                id="batch-group"
                className="action"
                type="button"
                disabled={!selected.length || pending}
                onClick={() =>
                  state &&
                  setDialog({
                    type: "group",
                    revision: state.revision,
                    ids: selected,
                    parentId: folderId,
                  })
                }
              >
                成组
              </button>
              <label>
                尺寸
                <select
                  id="batch-size"
                  value=""
                  disabled={!selected.length || pending}
                  onChange={(event) => {
                    if (event.target.value)
                      act({ type: "resize", ids: selected, size: event.target.value as Size });
                  }}
                >
                  <Options
                    choices={[
                      ["", "调整尺寸"],
                      ["small", "小"],
                      ["medium", "中"],
                      ["large", "大"],
                    ]}
                  />
                </select>
              </label>
              <button
                id="batch-delete"
                className="action danger"
                type="button"
                disabled={!selected.length || pending}
                onClick={() => act({ type: "delete", ids: selected }, "已移到回收站。")}
              >
                删除
              </button>
              <small>拖动卡片边缘排序，拖到文件夹中央移入。</small>
            </div>
            <div id="cards" className="cards">
              {cards(visible, "main")}
            </div>
            <p id="empty" className="empty" hidden={!state || visible.length > 0}>
              {term
                ? "没有匹配的收藏，按回车搜索网页。"
                : "这里还没有收藏，点击「＋ 网站」或拖入收藏。"}
            </p>
          </section>
        </main>
      </div>
      {dialog && state && (
        <Dialog
          dialog={dialog}
          state={state}
          close={closeDialog}
          save={save}
          preview={setPreview}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Workbench />
  </StrictMode>,
);
