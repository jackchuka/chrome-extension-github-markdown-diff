import "./style.css";
import { TABLE, markdownTables, viewSwitch, fileContainer } from "@/lib/github/diff-table";
import { isStale, renderTable, showSource } from "@/lib/render/table";
import { loadSettings, watchSettings, type Settings } from "@/lib/settings";

export default defineContentScript({
  matches: ["https://github.com/*"],
  runAt: "document_idle",
  async main(ctx) {
    let settings = await loadSettings();
    /** Files whose view the reader switched by hand, keyed by path. */
    const chosen = new Map<string, boolean>();
    const wantsRendered = (path: string) => chosen.get(path) ?? settings.defaultView === "rendered";

    let timer: number | undefined;
    const observer = new MutationObserver(() => {
      clearTimeout(timer);
      timer = ctx.setTimeout(sync, 200);
    });

    function applySettings(): void {
      const root = document.documentElement;
      root.dataset.mdrChanges = settings.showChanges ? "on" : "off";
      root.dataset.mdrNumbers = settings.showLineNumbers ? "on" : "off";
    }

    function ensureToggle(table: HTMLTableElement, path: string): void {
      const anchor = viewSwitch(table);
      if (!anchor) return;
      let button = fileContainer(table)?.querySelector<HTMLButtonElement>(".mdr-toggle");
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.className = "mdr-toggle";
        button.textContent = "Rendered";
        button.addEventListener("click", () => {
          chosen.set(path, !wantsRendered(path));
          sync();
        });
        anchor.before(button);
      }
      button.setAttribute("aria-pressed", String(wantsRendered(path)));
    }

    function sync(): void {
      if (ctx.isInvalid) return;
      observer.disconnect();
      try {
        for (const { table, path } of markdownTables()) {
          ensureToggle(table, path);
          if (!wantsRendered(path)) showSource(table);
          else if (isStale(table)) renderTable(table, path, settings);
        }
      } finally {
        observer.observe(document.body, { childList: true, subtree: true });
      }
    }

    /** Forces every rendered diff to be rebuilt on the next sync. */
    function invalidate(): void {
      document
        .querySelectorAll(`${TABLE}[data-mdr]`)
        .forEach((table) => table.removeAttribute("data-mdr"));
      sync();
    }

    watchSettings((next: Settings) => {
      if (ctx.isInvalid) return;
      settings = next;
      applySettings();
      invalidate();
    });

    ctx.addEventListener(document, "click", (event) => {
      const link = (event.target as Element | null)?.closest?.('tr[data-mdr-block] a[href^="#"]');
      if (!link) return;
      const slug = decodeURIComponent(link.getAttribute("href")!.slice(1)).toLowerCase();
      const target = `[data-mdr-slug="${CSS.escape(slug)}"]`;
      const heading =
        link.closest(TABLE)?.querySelector(target) ?? document.querySelector(`${TABLE} ${target}`);
      if (!heading) return;
      event.preventDefault();
      heading.scrollIntoView({ block: "start" });
    });

    let resizeTimer: number | undefined;
    ctx.addEventListener(window, "resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = ctx.setTimeout(invalidate, 300);
    });

    ctx.onInvalidated(() => observer.disconnect());
    applySettings();
    sync();
  },
});
