import { escapeHtml } from "./escape";

export function splitFrontMatter(lines: string[]): { end: number; html: string } | null {
  if (lines[0]?.trim() !== "---") return null;
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === "---");
  if (end < 1) return null;
  const items: [string, string][] = [];
  for (const line of lines.slice(1, end)) {
    const match = /^([\w-]+):\s*(.*)$/.exec(line);
    const last = items.at(-1);
    if (match) items.push([match[1]!, match[2]!]);
    else if (last) last[1] += `\n${line}`;
  }
  const rows = items.map(
    ([key, value]) => `<tr><th>${escapeHtml(key)}</th><td>${escapeHtml(value)}</td></tr>`,
  );
  return {
    end: end + 1,
    html: `<table class="mdr-front-matter"><tbody>${rows.join("")}</tbody></table>`,
  };
}
