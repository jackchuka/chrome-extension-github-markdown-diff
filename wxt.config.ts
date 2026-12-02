import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { defineConfig } from "wxt";

// Chrome refuses to load an extension script that contains Unicode noncharacters
// ("It isn't UTF-8 encoded"), and bundled libraries carry a few inside regular
// expressions. Writing them as escapes keeps the code identical and loadable.
function isNoncharacter(codePoint: number): boolean {
  return (codePoint >= 0xfdd0 && codePoint <= 0xfdef) || (codePoint & 0xfffe) === 0xfffe;
}

function escapeNoncharacters(code: string): string {
  return code.replace(/\P{ASCII}/gu, (char) =>
    isNoncharacter(char.codePointAt(0)!)
      ? char
          .split("")
          .map((unit) => "\\" + "u" + unit.charCodeAt(0).toString(16).padStart(4, "0"))
          .join("")
      : char,
  );
}

export default defineConfig({
  manifest: {
    name: "Rendered Markdown Diff for GitHub",
    description:
      "Read Markdown files in GitHub pull request diffs as rendered text and review them with the native comment UI. Independent extension, not affiliated with GitHub.",
    homepage_url: "https://github.com/jackchuka/chrome-extension-github-markdown-diff",
    permissions: ["scripting", "storage"],
    host_permissions: ["https://github.com/*"],
  },
  hooks: {
    "build:done": async (wxt) => {
      const files = await readdir(wxt.config.outDir, { recursive: true });
      for (const file of files.filter((name: string) => name.endsWith(".js"))) {
        const target = path.join(wxt.config.outDir, file);
        const code = await readFile(target, "utf8");
        const escaped = escapeNoncharacters(code);
        if (escaped !== code) await writeFile(target, escaped);
      }
    },
  },
});
