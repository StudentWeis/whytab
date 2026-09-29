export type Size = "small" | "medium" | "large";
export type Engine = "browser" | "google" | "bing" | "duckduckgo";
export interface Settings {
  theme: "system" | "light" | "dark";
  accent: string;
  background: string;
  overlay: number;
  blur: number;
  searchStyle: "full" | "simple";
  cardStyle: "description" | "icons";
  gap: number;
  radius: number;
  opacity: number;
  effect: "off" | "fire" | "particles";
  intensity: number;
  engine: Engine;
  suggestions: "off" | "google";
}
interface EntryBase {
  id: string;
  name: string;
  parentId: string | null;
  size: Size;
}
export interface Site extends EntryBase {
  type: "site";
  url: string;
  description: string;
  icon: string;
  pinned: boolean;
  color: "ink" | "green" | "clay" | "red" | "blue";
}
export interface Folder extends EntryBase {
  type: "folder";
}
export type Entry = Site | Folder;
export type EntryInput = Partial<Omit<Site, "type">> & { type: "site" | "folder"; name: string };
export interface LegacySite extends Partial<Site> {
  name: string;
  url: string;
  group: string;
}
export interface Bookmark {
  id?: string;
  title?: string;
  url?: string;
  children?: Bookmark[];
}
export interface State {
  version: 2;
  revision: number;
  nodes: Entry[];
  trash: { id: string; name: string; at: number; entries: { node: Entry; index: number }[] }[];
  settings: Settings;
}
export type Command =
  | { type: "add"; node: EntryInput }
  | { type: "edit"; id: string; patch: Partial<Omit<Site, "type">> }
  | { type: "move"; ids: string[]; parentId: string | null; beforeId?: string }
  | { type: "reorderFavorites"; ids: string[]; beforeId?: string }
  | { type: "group"; ids: string[]; name: string; parentId: string | null }
  | { type: "resize"; ids: string[]; size: Size }
  | { type: "delete"; ids: string[] }
  | { type: "restore"; id: string }
  | { type: "import"; tree: Bookmark[]; parentId: string | null }
  | { type: "settings"; patch: Partial<Settings> };
export type Request =
  | { type: "load"; legacy?: LegacySite[]; engine?: string | null }
  | { type: "mutate"; revision: number; command: Command };
export type RangeSetting = "overlay" | "blur" | "gap" | "radius" | "opacity" | "intensity";
export interface Model {
  key: string;
  defaults: Settings;
  ranges: Record<RangeSetting, readonly [number, number]>;
  request(state: State | null, message: Request): { state: State | null; write: boolean };
  url(value: string): string;
  settings(input: Partial<Settings>): Settings;
  validate(state: unknown): State;
  migrate(sites: LegacySite[], engine?: string | null): State;
  apply(state: State, command: Command): State;
  descendants(state: State, ids: string[]): Set<string>;
  path(state: State, id: string): string;
  pathIds(state: State, id: string): string[];
  importPlan(
    state: State,
    tree: Bookmark[],
    parentId?: string | null,
  ): {
    nodes: Entry[];
    sites: number;
    duplicates: number;
    unsupported: number;
  };
}
