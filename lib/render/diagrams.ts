import type { Mermaid } from "mermaid";

declare global {
  var __mdrMermaid: Mermaid | undefined;
}

const rendered = new Map<string, string>();
let sequence = 0;
let loading: Promise<Mermaid | null> | null = null;

/** Mermaid is large, so the background injects it into this tab only once a diagram shows up. */
function loadMermaid(): Promise<Mermaid | null> {
  loading ??= browser.runtime
    .sendMessage({ type: "mdr:load-mermaid" })
    .then(() => {
      const mermaid = globalThis.__mdrMermaid ?? null;
      if (mermaid) {
        const [r = 255, g = 255, b = 255] = (
          getComputedStyle(document.body).backgroundColor.match(/\d+/g) ?? []
        ).map(Number);
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: r + g + b < 384 ? "dark" : "default",
        });
      }
      return mermaid;
    })
    .catch(() => null);
  return loading;
}

function show(placeholder: Element, svg: string): void {
  if (!placeholder.isConnected) return;
  const box = document.createElement("div");
  box.className = "mdr-diagram";
  box.innerHTML = svg;
  placeholder.replaceWith(box);
}

export async function drawDiagrams(root: ParentNode): Promise<void> {
  const placeholders = [...root.querySelectorAll("pre[data-mdr-mermaid]")];
  if (placeholders.length === 0) return;
  const pending: Element[] = [];
  for (const placeholder of placeholders) {
    const cached = rendered.get(placeholder.textContent ?? "");
    if (cached) show(placeholder, cached);
    else pending.push(placeholder);
  }
  if (pending.length === 0) return;
  const mermaid = await loadMermaid();
  if (!mermaid) return;
  for (const placeholder of pending) {
    const code = placeholder.textContent ?? "";
    try {
      const { svg } = await mermaid.render(`mdr-diagram-${++sequence}`, code);
      rendered.set(code, svg);
      show(placeholder, svg);
    } catch {
      placeholder.removeAttribute("data-mdr-mermaid");
    }
  }
}
