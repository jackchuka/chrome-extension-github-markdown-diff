import mermaid from "mermaid";

/** Built as its own file and injected into a tab on demand, next to the content script. */
export default defineUnlistedScript(() => {
  globalThis.__mdrMermaid = mermaid;
});
