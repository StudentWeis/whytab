// Lucide 官方静态 SVG，通过 CDN 引用；CSS mask 让图标跟随文字颜色。
globalThis.workspaceIcon = (name) => {
  const names = new Set([
    "grid-2x2",
    "star",
    "compass",
    "code-xml",
    "sparkles",
    "book-open",
    "calendar",
    "globe",
    "search",
    "search-x",
    "arrow-up-right",
  ]);
  if (!names.has(name)) return null;
  const node = document.createElement("span");
  node.className = "icon";
  node.setAttribute("aria-hidden", "true");
  node.style.maskImage = `url("https://cdn.jsdelivr.net/npm/lucide-static@1.45.0/icons/${name}.svg")`;
  return node;
};
