// Loads the built extension in Chromium and drives it against a local page that
// mimics a pull request diff, served under a github.com URL so the content
// script matches. Run with `pnpm e2e`.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const extension = path.resolve(here, "../.output/chrome-mv3");
const fixture = await readFile(path.join(here, "fixture.html"), "utf8");
const profile = await mkdtemp(path.join(tmpdir(), "mdr-e2e-"));

const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: true,
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  viewport: { width: 1400, height: 900 },
});

try {
  const page = await context.newPage();
  await page.route("https://github.com/**", (route) =>
    route.request().resourceType() === "document"
      ? route.fulfill({ contentType: "text/html", body: fixture })
      : route.fulfill({ status: 204, body: "" }),
  );
  await page.goto("https://github.com/acme/docs/pull/1/changes");

  const table = page.locator('table[aria-label="Diff for: docs/guide.md"]');
  await table.and(page.locator('[data-mdr="on"]')).waitFor({ timeout: 10_000 });

  const blocks = table.locator("tr[data-mdr-block]");
  assert.deepEqual(await blocks.locator(".mdr-num").allTextContents(), [
    "1",
    "3",
    "5",
    "7",
    "8",
    "10–13",
    "15–17",
  ]);
  assert.equal(
    await table.locator("tr[data-mdr-src]:visible").count(),
    0,
    "source rows are hidden",
  );

  assert.equal(
    await blocks.locator("a").first().getAttribute("href"),
    "/acme/docs/blob/0123456789abcdef0123456789abcdef01234567/docs/setup.md",
  );
  assert.equal(
    await blocks.locator("img").first().getAttribute("src"),
    "/acme/docs/raw/0123456789abcdef0123456789abcdef01234567/docs/images/overview.png",
  );
  assert.equal(
    await blocks.locator("pre code .pl-k").count(),
    1,
    "fence reuses the page's highlighting",
  );

  await table.locator(".mdr-diagram svg").waitFor({ timeout: 20_000 });
  assert.equal(
    await table.locator("pre[data-mdr-mermaid]").count(),
    0,
    "diagram replaced its placeholder",
  );

  const paragraph = blocks.nth(1);
  await paragraph.hover();
  await paragraph.locator(".mdr-add").click();
  const form = table.locator("tr[data-mdr-src] textarea");
  await form.waitFor({ timeout: 5_000 });
  assert.equal(await form.getAttribute("aria-label"), "Comment on line 3");
  assert.ok(await form.isVisible(), "the page's own comment form shows under the rendered block");
  assert.ok(
    await table.locator("tr[data-mdr-src] [data-inline-markers] code").first().isVisible(),
    "code inside a comment thread stays visible",
  );

  const fence = blocks.nth(6);
  await fence.hover();
  await fence.locator(".mdr-add").click();
  await table
    .locator('tr[data-mdr-src] textarea[aria-label="Comment on line 16"]')
    .waitFor({ timeout: 5_000 });

  const diagram = blocks.nth(5);
  await diagram.hover();
  await diagram.locator(".mdr-add").click();
  await table
    .locator('tr[data-mdr-src] textarea[aria-label="Comment on lines 10 to 13"]')
    .waitFor({ timeout: 5_000 });

  const secondItem = blocks.filter({ hasText: "second item" });
  await secondItem.locator("li").hover();
  const itemButton = secondItem.locator(".mdr-add");
  assert.equal(await itemButton.getAttribute("aria-label"), "Comment on line 8");
  await itemButton.click();
  await table
    .locator('tr[data-mdr-src] textarea[aria-label="Comment on line 8"]')
    .waitFor({ timeout: 5_000 });

  await page.evaluate(() => {
    const items = [...document.querySelectorAll("tr[data-mdr-block] li")];
    const range = document.createRange();
    range.setStart(items[0].firstChild, 0);
    range.setEnd(items[1].firstChild, 6);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  const selectionButton = page.locator(".mdr-comment-selection");
  await selectionButton.waitFor({ timeout: 5_000 });
  assert.equal(await selectionButton.textContent(), "Comment on lines 7–8");
  await selectionButton.click();
  await table
    .locator('tr[data-mdr-src] textarea[aria-label="Comment on lines 7 to 8"]')
    .waitFor({ timeout: 5_000 });
  assert.equal(await selectionButton.count(), 0, "the button goes once the form opens");

  await page.evaluate(() => {
    const item = [...document.querySelectorAll("tr[data-mdr-block] li")][1];
    const range = document.createRange();
    range.setStart(item.firstChild, 0);
    range.setEnd(item.firstChild, 6);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  await selectionButton.waitFor({ timeout: 5_000 });
  assert.equal(await selectionButton.textContent(), "Comment on line 8");
  await selectionButton.click();
  await table
    .locator('tr[data-mdr-src] textarea[aria-label="Comment on line 8"]')
    .waitFor({ timeout: 5_000 });

  const toggle = page.locator(".mdr-toggle");
  assert.equal(await toggle.getAttribute("aria-pressed"), "true");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false");
  assert.equal(await blocks.first().isVisible(), false, "rendered blocks hide in source view");
  assert.ok(await table.locator("code").first().isVisible(), "source is back");
  await toggle.click();
  await table.and(page.locator('[data-mdr="on"]')).waitFor();

  await page.evaluate(() => window.showRichDiff());
  await toggle.waitFor({ state: "detached", timeout: 5_000 });
  await page.evaluate(() => window.showSourceDiff());
  await table.and(page.locator('[data-mdr="on"]')).waitFor({ timeout: 5_000 });
  assert.equal(await page.locator(".mdr-toggle").count(), 1, "toggle is back with the source");

  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));

  // What the background does after an update: inject a fresh copy next to the old one.
  const blockCount = await blocks.count();
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: "https://github.com/*" });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content-scripts/content.js"],
    });
  });
  await page.waitForTimeout(1_000);
  assert.equal(await blocks.count(), blockCount, "a new instance does not duplicate blocks");
  assert.equal(await page.locator(".mdr-toggle").count(), 1, "a new instance leaves one toggle");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false", "the new toggle responds");
  await toggle.click();
  await table.and(page.locator('[data-mdr="on"]')).waitFor();
  await worker.evaluate(() => chrome.storage.sync.set({ showLineNumbers: false }));
  await blocks.first().locator(".mdr-num").waitFor({ state: "hidden", timeout: 5_000 });

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup.html`);
  assert.equal(await popup.locator('input[name="showLineNumbers"]').isChecked(), false);
  assert.ok(await popup.locator('input[value="rendered"]').isChecked());
  await popup.getByText("Source", { exact: true }).click();
  await popup.locator('input[name="showLineNumbers"]').check();
  await popup.close();
  assert.deepEqual(
    await worker.evaluate(() => chrome.storage.sync.get(["defaultView", "showLineNumbers"])),
    { defaultView: "source", showLineNumbers: true },
  );

  await page.reload();
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute("aria-pressed"), "false", "files open as source");
  assert.equal(await page.locator('table[data-mdr="on"]').count(), 0);
  await toggle.click();
  await table.and(page.locator('[data-mdr="on"]')).waitFor();
  assert.ok(await blocks.first().locator(".mdr-num").isVisible());

  console.log("e2e smoke passed");
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
