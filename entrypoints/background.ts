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
});
