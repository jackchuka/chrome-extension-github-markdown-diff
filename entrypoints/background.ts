import type { ScriptPublicPath } from "wxt/utils/inject-script";

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== "mdr:load-mermaid" || sender.tab?.id === undefined) return;
    browser.scripting
      .executeScript({
        target: { tabId: sender.tab.id, frameIds: [sender.frameId ?? 0] },
        files: ["/mermaid.js"],
      })
      .then(
        () => respond(true),
        () => respond(false),
      );
    return true;
  });

  // Chrome does not inject content scripts into tabs that were already open, so
  // after an install or update those tabs would keep a stale, disconnected copy.
  browser.runtime.onInstalled.addListener(async () => {
    for (const script of browser.runtime.getManifest().content_scripts ?? []) {
      const tabs = await browser.tabs.query({ url: script.matches ?? [] });
      for (const tab of tabs) {
        if (tab.id === undefined || tab.discarded) continue;
        const target = { tabId: tab.id };
        if (script.css?.length) {
          await browser.scripting.insertCSS({ target, files: script.css }).catch(() => {});
        }
        if (script.js?.length) {
          // Paths come from this extension's own manifest.
          const files = script.js as ScriptPublicPath[];
          await browser.scripting.executeScript({ target, files }).catch(() => {});
        }
      }
    }
  });
});
