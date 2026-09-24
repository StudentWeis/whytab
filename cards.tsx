import { useState } from "react";
import type { DragEvent } from "react";
import { Icon } from "./icons";
import { W } from "./runtime";
import type { Entry, Site, State } from "./types";

export function Badge({ site }: { site: Site }) {
  const [failed, setFailed] = useState("");
  const src = site.icon || new URL("/favicon.ico", site.url).href;
  return (
    <span className={`site-icon ${site.color}`} aria-hidden="true">
      {failed === src ? (
        <Icon name="globe" />
      ) : (
        <img
          src={src}
          alt=""
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(src)}
        />
      )}
    </span>
  );
}
export function dropKind(event: DragEvent, item: Entry) {
  const rect = event.currentTarget.getBoundingClientRect();
  const fraction = (event.clientX - rect.left) / rect.width;
  return item.type === "folder" && fraction > 0.25 && fraction < 0.75
    ? "inside"
    : fraction < 0.5
      ? "before"
      : "after";
}
export type Area = "main" | "favorites";
export interface Dragging {
  ids: string[];
  area: Area;
}
export interface Drop {
  id: string;
  area: Area;
  kind: string;
}
export function Card({
  item,
  state,
  area,
  managing,
  selected,
  term,
  hint,
  featured,
  navigate,
  toggle,
  edit,
  remove,
  shift,
  dragging,
  drop,
  startDrag,
  stopDrag,
  dragOver,
  onDrop,
}: {
  item: Entry;
  state: State;
  area: Area;
  managing: boolean;
  selected: boolean;
  term: string;
  hint?: string;
  featured?: boolean;
  navigate: (id: string) => void;
  toggle: () => void;
  edit: () => void;
  remove: () => void;
  shift: (direction: number) => void;
  dragging: Dragging | null;
  drop: Drop | null;
  startDrag: (event: DragEvent) => void;
  stopDrag: () => void;
  dragOver: (event: DragEvent) => void;
  onDrop: (event: DragEvent) => void;
}) {
  const children = state.nodes.filter((child) => child.parentId === item.id);
  const content = (
    <>
      {item.type === "site" ? (
        <Badge site={item} />
      ) : (
        <span className="folder-preview">
          <Icon name="folder" />
          {children
            .filter((child): child is Site => child.type === "site")
            .slice(0, 3)
            .map((child) => (
              <Badge key={child.id} site={child} />
            ))}
        </span>
      )}
      <strong>{item.name}</strong>
      {item.type === "folder" ? (
        <small>{children.length} 项收藏</small>
      ) : (
        <small className="description">{item.description || new URL(item.url).hostname}</small>
      )}
      {term && <small className="path">{W.path(state, item.id)}</small>}
    </>
  );
  return (
    <article
      className={[
        "tile",
        managing && "organizing",
        selected && "selected",
        featured && "featured",
        dragging?.area === area && dragging.ids.includes(item.id) && "dragging",
        drop?.id === item.id && drop.area === area && `drop-${drop.kind}`,
      ]
        .filter(Boolean)
        .join(" ")}
      data-id={item.id}
      data-size={item.size}
      draggable={managing}
      onDragStart={startDrag}
      onDragEnd={stopDrag}
      onDragOver={dragOver}
      onDrop={onDrop}
    >
      {item.type === "site" ? (
        <a className="card-link result" href={item.url} title={item.url} draggable={false}>
          {content}
        </a>
      ) : (
        <button
          type="button"
          className="card-link result"
          draggable={false}
          onClick={() => navigate(item.id)}
        >
          {content}
        </button>
      )}
      {hint && (
        <span className="key-hint" aria-hidden="true">
          {hint}
        </span>
      )}
      {managing && (
        <>
          <input
            className="select-item"
            type="checkbox"
            aria-label={`选择 ${item.name}`}
            checked={selected}
            onChange={toggle}
          />
          <div className="card-actions">
            <button
              type="button"
              className="action"
              aria-label={`编辑 ${item.name}`}
              onClick={edit}
            >
              编辑
            </button>
            <button type="button" className="action" onClick={() => shift(-1)}>
              前移
            </button>
            <button type="button" className="action" onClick={() => shift(1)}>
              后移
            </button>
            <button
              type="button"
              className="action"
              aria-label={`删除 ${item.name}`}
              onClick={remove}
            >
              删除
            </button>
          </div>
        </>
      )}
    </article>
  );
}
