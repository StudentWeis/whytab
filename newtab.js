const sites = globalThis.WORKSPACE_SITES;
const icon = globalThis.workspaceIcon;
const groupIcons = { 开发: "code-xml", AI: "sparkles", 阅读: "book-open", 日常: "calendar" };
for (const slot of document.querySelectorAll("[data-icon]")) {
  const graphic = icon(slot.dataset.icon);
  if (graphic) slot.replaceChildren(graphic);
}
const groupNames = [...new Set(sites.map((site) => site.group))];
const query = document.querySelector("#query");
const engine = document.querySelector("#engine");
let activeGroup = "全部";
const storageKey = "wei-workspace-engine";
const searchUrls = {
  google: "https://www.google.com/search?q=",
  bing: "https://www.bing.com/search?q=",
  duckduckgo: "https://duckduckgo.com/?q=",
};
try {
  const saved = localStorage.getItem(storageKey);
  if (Object.hasOwn(searchUrls, saved)) engine.value = saved;
} catch {
  /* 搜索在浏览器禁用存储时仍可使用。 */
}
engine.addEventListener("change", () => {
  try {
    localStorage.setItem(storageKey, engine.value);
  } catch {
    /* 存储为可选。 */
  }
});

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function siteLink(site, favorite = false) {
  const link = element("a", favorite ? "favorite" : "site-row");
  link.href = site.url;
  link.title = `${site.name} · ${new URL(site.url).hostname}`;
  const badge = element("span", `site-icon ${site.color}`);
  const image = element("img", "favicon");
  image.alt = "";
  image.referrerPolicy = "no-referrer";
  image.width = 24;
  image.height = 24;
  image.addEventListener("error", () => badge.replaceChildren(icon("globe")), { once: true });
  image.src = site.icon;
  badge.append(image);
  badge.setAttribute("aria-hidden", "true");
  link.append(badge);
  const label = favorite ? link : element("span");
  label.append(element("strong", "", site.name), element("small", "", site.description));
  if (!favorite) link.append(label);
  if (favorite) {
    const arrow = icon("arrow-up-right");
    arrow.classList.add("link-arrow");
    link.append(arrow);
  }
  return link;
}

for (const name of ["全部", ...groupNames]) {
  const button = element("button", "", name);
  button.type = "button";
  button.setAttribute("aria-pressed", String(name === activeGroup));
  button.addEventListener("click", () => {
    activeGroup = name;
    for (const sibling of button.parentElement.children)
      sibling.setAttribute("aria-pressed", String(sibling === button));
    render();
  });
  document.querySelector("#filters").append(button);
}

function render() {
  const term = query.value.trim().toLocaleLowerCase();
  const matching = sites.filter(
    (site) =>
      (activeGroup === "全部" || site.group === activeGroup) &&
      `${site.name} ${site.description} ${site.url} ${site.group}`
        .toLocaleLowerCase()
        .includes(term),
  );
  const favorites = matching.filter((site) => site.pinned);
  document
    .querySelector("#favorites")
    .replaceChildren(...favorites.map((site) => siteLink(site, true)));
  document.querySelector("#favorites-section").hidden = favorites.length === 0;
  const groups = document.querySelector("#groups");
  groups.replaceChildren();
  for (const name of groupNames) {
    const members = matching.filter((site) => site.group === name);
    if (!members.length) continue;
    const section = element("section", "group");
    section.setAttribute("aria-label", name);
    const heading = element("div", "group-heading");
    heading.append(
      element("h3", "", name),
      element("span", "", String(members.length).padStart(2, "0")),
    );
    const graphic = icon(groupIcons[name]);
    if (graphic) heading.querySelector("h3").prepend(graphic);
    section.append(heading, ...members.map((site) => siteLink(site)));
    groups.append(section);
  }
  document.querySelector("#empty").hidden = matching.length !== 0;
  document.querySelector("#result-status").textContent =
    term || activeGroup !== "全部" ? `${matching.length} 个入口` : "";
}

query.addEventListener("input", render);
document.querySelector("#search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const term = query.value.trim();
  if (term) window.location.assign(searchUrls[engine.value] + encodeURIComponent(term));
});
document.addEventListener("keydown", (event) => {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
  const editing =
    /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName) || event.target.isContentEditable;
  if (event.key === "/" && !editing) {
    event.preventDefault();
    query.focus();
  }
  if (event.key === "Escape") {
    query.value = "";
    activeGroup = "全部";
    document
      .querySelectorAll("#filters button")
      .forEach((button) =>
        button.setAttribute("aria-pressed", String(button.textContent === "全部")),
      );
    render();
    query.focus();
  }
  if (!["ArrowDown", "ArrowUp"].includes(event.key) || (editing && event.target !== query)) return;
  const links = [...document.querySelectorAll(".favorite, .site-row")];
  const index = links.indexOf(document.activeElement);
  if (event.target !== query && index < 0) return;
  if (!links.length) return;
  event.preventDefault();
  const next =
    index < 0
      ? event.key === "ArrowDown"
        ? 0
        : links.length - 1
      : (index + (event.key === "ArrowDown" ? 1 : -1) + links.length) % links.length;
  links[next].focus();
});

function updateDate() {
  const now = new Date();
  document.querySelector("#date").textContent = new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "long",
  }).format(now);
}
updateDate();
setInterval(updateDate, 60_000);
render();
