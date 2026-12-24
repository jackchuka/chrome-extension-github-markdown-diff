# Chrome Web Store listing draft

Upload: `chrome-extension-github-markdown-diff-0.2.0-chrome.zip` (in this folder)

## Store listing

**Name** (from the manifest)

Rendered Markdown Diff for GitHub

**Summary** (from the manifest, 125 characters)

Review Markdown in GitHub pull request diffs as rendered text, with native comments. Independent, not affiliated with GitHub.

**Category**

Developer Tools

**Language**

English

**Description**

Review Markdown in pull requests as rendered text, with GitHub's own comment UI.

GitHub gives you two ways to read a Markdown change, and neither works well for review. The rich diff renders the document but does not let you comment on it. The source diff lets you comment, but a long document is hard to read as raw Markdown.

This extension shows the rendered document where the source diff was, and keeps a "+" button next to every line. Pressing it opens GitHub's native comment form on that source line, and selecting text comments on the lines it covers, so comments, suggestions, replies and resolving work exactly as they always do.

FEATURES

• Rendered in place: .md, .mdx and .markdown files in "Files changed", in both unified and split layouts. Other files are left untouched.
• Native comments: the "+" button follows the pointer to the source line under it, even inside a wrapped paragraph or a nested list, and drives GitHub's own comment form. Select text to comment on a range of lines. No token and no API calls.
• Source line numbers next to every block.
• Change marks: in modified files, added blocks are green, rewritten blocks are yellow and deleted blocks are red, each rendered in place. In a rewritten block the added and deleted words are marked in the text.
• Before view: a rewritten block shows its old version on demand, so a replaced image or reworded paragraph can be compared. Changed alt text and link URLs, which the rendering hides, are listed under the block.
• Mermaid diagrams, loaded only on pages that contain one.
• Relative links and images resolve against the pull request's head commit.
• A "Rendered" button in each file header switches that file back to the source diff.
• Follows your GitHub theme, light or dark.

SETTINGS

Click the toolbar icon to choose whether files open rendered or as source, and to turn change marks, line numbers and diagrams on or off. Changes apply to open tabs right away.

PRIVACY

Everything runs in your browser. To render a block that a diff shows only part of, the extension reads the file being reviewed from GitHub, at the pull request's head and base commits. It collects nothing and sends nothing anywhere.

LIMITS

• Some GitHub-specific Markdown is not rendered the way GitHub does: alerts, task lists, footnotes, math, emoji shortcodes.
• Works on github.com only.
• The extension depends on GitHub's page structure and may need an update when GitHub changes it.

Open source: https://github.com/jackchuka/chrome-extension-github-markdown-diff

Independent extension, not affiliated with GitHub.

**Screenshots** (1280×800, in this folder)

1. `screenshot-1-rendered.png`
2. `screenshot-2-settings.png`
3. `screenshot-3-comments.png`

**Homepage / support URL**

https://github.com/jackchuka/chrome-extension-github-markdown-diff
https://github.com/jackchuka/chrome-extension-github-markdown-diff/issues

## Privacy practices

**Single purpose**

Show Markdown files in GitHub pull request diffs as rendered text so they can be read and reviewed in place.

**Permission justifications**

- `scripting`: Used to load the bundled Mermaid diagram library into a GitHub pull request tab, and only when that page contains a Mermaid diagram. The library is large, so it is not part of the content script that runs on every page. Only files packaged with the extension are injected.
- `storage`: Used to save the four display settings chosen in the popup (default view, change marks, line numbers, diagrams). No other data is stored.
- Host permission `https://github.com/*`: The extension reads the Markdown diff shown on GitHub pull request pages and replaces its display with rendered text. It needs access to github.com pages to do that, and it runs nowhere else. To render a Markdown block that the diff shows only part of, it also reads the file under review at the pull request's head and base commits from github.com (served from raw.githubusercontent.com), using the reader's existing GitHub session. Nothing is sent anywhere else.

**Remote code**

No. All code, including the Markdown and diagram libraries, is packaged with the extension.

**Data usage**

The extension does not collect or transmit any user data. None of the data categories apply.

Certify all three statements:

- Data is not sold or transferred to third parties.
- Data is not used or transferred for purposes unrelated to the item's single purpose.
- Data is not used or transferred to determine creditworthiness or for lending purposes.

**Privacy policy URL**

Not required when no user data is collected. If the dashboard asks for one, the README's "How it works" section states that nothing is collected:
https://github.com/jackchuka/chrome-extension-github-markdown-diff#how-it-works
