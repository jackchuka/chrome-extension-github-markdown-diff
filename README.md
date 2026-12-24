<div align="center">

# Rendered Markdown Diff for GitHub

**Review Markdown in pull requests as rendered text, with GitHub's own comment UI.**

A Chrome extension that renders Markdown files in place in the "Files changed" view.<br>
Comments, suggestions and threads keep working because they are still GitHub's.

[![Test](https://github.com/jackchuka/chrome-extension-github-markdown-diff/actions/workflows/test.yml/badge.svg)](https://github.com/jackchuka/chrome-extension-github-markdown-diff/actions/workflows/test.yml)
[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/gbgmbhpmjodoidpbgceiimnbelnlbnen)](https://chromewebstore.google.com/detail/gbgmbhpmjodoidpbgceiimnbelnlbnen)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

<img src="assets/screenshot.png" alt="A pull request diff where a Markdown file is shown as rendered text with a diagram and line numbers, and a comment button sits next to the hovered line of a code block, while the code file below it is an ordinary diff." width="860">

[Features](#features) · [Installation](#installation) · [Settings](#settings) · [How it works](#how-it-works) · [Limits](#limits)

</div>

---

GitHub gives you two ways to read a Markdown change, and neither works for review. The rich diff renders the document but does not let you comment on it. The source diff lets you comment, but a long design document is hard to read as raw Markdown, especially when each paragraph is a single line.

**Rendered Markdown Diff** shows the rendered document where the source diff was and keeps a `+` button next to every line. Pressing it opens GitHub's native comment form on that source line, and selecting text comments on the lines it covers, so reviews, suggestions, replies and resolving behave exactly as they always do.

Independent extension, not affiliated with GitHub.

## Features

- **Rendered in place** — `.md`, `.mdx` and `.markdown` files in "Files changed", in both unified and split layouts. Other files are left untouched.
- **Native comments** — the `+` button follows the pointer to the source line under it, even inside a wrapped paragraph or a nested list, and drives GitHub's own comment form. Select text to comment on a range of lines. No token, no API calls.
- **Source line numbers** — every block shows the lines it was rendered from.
- **Change marks** — in modified files, added blocks are green, rewritten blocks are yellow in the gutter and deleted blocks are red, each rendered in place. In a rewritten block the added words are green and the deleted ones are red and struck through, down to single table cells and lines of code; blocks with little in common are shown as one deleted and one added. If the old file cannot be read, deleted lines stay visible as source.
- **Before view** — a rewritten block has a "Before" button that shows its old version, rendered from the base commit, so a replaced image or reworded paragraph can be compared. Edits the rendering hides, such as an image's alt text or a link's URL, are listed under the block with the changed words marked.
- **Mermaid diagrams** — rendered inline; the library is loaded only on pages that contain a diagram.
- **Working links and images** — relative paths resolve against the pull request's head commit, and heading links jump within the file.
- **One click back to source** — a "Rendered" button in each file header switches that file to the source diff.
- **Follows your GitHub theme** — it reuses the page's own Markdown styles and colors.

## Installation

Install it from the [Chrome Web Store](https://chromewebstore.google.com/detail/gbgmbhpmjodoidpbgceiimnbelnlbnen).

To build it from source instead:

```sh
pnpm install
pnpm build
```

Then open `chrome://extensions`, enable Developer mode, choose "Load unpacked" and select `.output/chrome-mv3`.

Requires Node.js 22 or later.

## Settings

Click the extension's toolbar icon. Changes apply to open pull request tabs immediately.

| Setting                 | Default  | What it does                                                   |
| ----------------------- | -------- | -------------------------------------------------------------- |
| Open Markdown files as  | Rendered | Whether a file starts rendered or as source                    |
| Show changes            | On       | Mark added and rewritten blocks and show deleted ones          |
| Show line numbers       | On       | Show source line numbers next to each block                    |
| Render Mermaid diagrams | On       | Draw `mermaid` code blocks as diagrams; off shows them as code |

## How it works

The extension never removes GitHub's diff. It hides the code of each source line and inserts a rendered block above it, so the threads and forms GitHub attaches to a line still appear, right under the rendered text.

To tell which Markdown block a line belongs to when a hunk starts or ends partway through one (front matter, a table, a code block), the extension reads the file at the pull request's head commit from `github.com`, which serves it from `raw.githubusercontent.com`. If the file cannot be read, each hunk is rendered on its own. For the "Before" view and deleted blocks it reads the file at the base commit the same way.

Everything runs in the page. Nothing is sent anywhere and no data is collected. The permissions are access to `github.com`, `scripting` (to load the diagram library into a tab when needed) and `storage` (for the settings above).

Raw HTML inside Markdown is sanitized before it is shown.

## Limits

- Modified files show the new version of the changed hunks; the old version of a rewritten block is shown on demand.
- Not rendered the way GitHub does: alerts (`> [!NOTE]`), task lists, footnotes, math, emoji shortcodes, `#123` / `@user` autolinks.
- Only `github.com` is supported, not GitHub Enterprise hosts.
- The extension depends on GitHub's page structure and can break when GitHub changes it.

## Development

```sh
pnpm dev        # launch a browser with the extension and reload on change
pnpm check      # typecheck, lint, format check, unit tests
pnpm e2e        # build, then drive the extension against a local diff fixture
```

`pnpm e2e` needs a Chromium build: `pnpm exec playwright install chromium`.

Code that knows about GitHub's markup lives in `lib/github/`. Turning Markdown lines into blocks is in `lib/markdown/`.

## License

MIT. Notices for bundled dependencies are generated into the extension as `third-party-licenses.txt`.
