/** A change the rendered block does not show, such as an image's alt text or a link's URL. */
export interface HiddenChange {
  label: string;
  before: string;
  after: string;
}

const HIDDEN: { selector: string; noun: string; attributes: [string, string][] }[] = [
  {
    selector: "img",
    noun: "Image",
    attributes: [
      ["alt", "alt text"],
      ["title", "title"],
    ],
  },
  {
    selector: "a[href]",
    noun: "Link",
    attributes: [
      ["href", "URL"],
      ["title", "title"],
    ],
  },
];

function parse(html: string): DocumentFragment {
  const template = document.createElement("template");
  template.innerHTML = html;
  return template.content;
}

function context(element: Element): string {
  const text = (element.textContent ?? "").trim().replace(/\s+/g, " ");
  if (!text) return "";
  return ` “${text.length > 40 ? `${text.slice(0, 40)}…` : text}”`;
}

/**
 * Attribute changes between the old and new HTML of a block that rendering
 * hides. Elements are paired in order, and only when both versions hold the
 * same number of them: otherwise the change is visible anyway.
 */
export function hiddenChanges(beforeHtml: string, afterHtml: string): HiddenChange[] {
  const before = parse(beforeHtml);
  const after = parse(afterHtml);
  const changes: HiddenChange[] = [];
  for (const { selector, noun, attributes } of HIDDEN) {
    const olds = [...before.querySelectorAll(selector)];
    const news = [...after.querySelectorAll(selector)];
    if (olds.length !== news.length) continue;
    news.forEach((element, index) => {
      for (const [name, label] of attributes) {
        const was = olds[index]!.getAttribute(name) ?? "";
        const now = element.getAttribute(name) ?? "";
        if (was !== now)
          changes.push({ label: `${noun} ${label}${context(element)}`, before: was, after: now });
      }
    });
  }
  return changes;
}

type Part = { text: string; changed: boolean };

/** Splits two texts into words and marks the words that differ, by longest common subsequence. */
export function wordDiff(before: string, after: string): { before: Part[]; after: Part[] } {
  const a = before.split(/(\s+)/).filter(Boolean);
  const b = after.split(/(\s+)/).filter(Boolean);
  const lengths = Array.from({ length: a.length + 1 }, () =>
    Array.from<number>({ length: b.length + 1 }).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lengths[i]![j] =
        a[i] === b[j]
          ? lengths[i + 1]![j + 1]! + 1
          : Math.max(lengths[i + 1]![j]!, lengths[i]![j + 1]!);
  const result = { before: [] as Part[], after: [] as Part[] };
  const push = (parts: Part[], text: string, changed: boolean) => {
    const last = parts.at(-1);
    if (last && last.changed === changed) last.text += text;
    else parts.push({ text, changed });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push(result.before, a[i]!, false);
      push(result.after, b[j]!, false);
      i++;
      j++;
    } else if (j < b.length && (i === a.length || lengths[i]![j + 1]! >= lengths[i + 1]![j]!)) {
      push(result.after, b[j++]!, true);
    } else {
      push(result.before, a[i++]!, true);
    }
  }
  return result;
}

function line(parts: Part[], mark: "del" | "ins"): HTMLElement {
  const element = document.createElement("div");
  element.className = `mdr-hidden-${mark}`;
  for (const { text, changed } of parts) {
    if (!changed) {
      element.append(text);
      continue;
    }
    const marked = document.createElement(mark);
    marked.textContent = text;
    element.append(marked);
  }
  return element;
}

/** A list of the hidden changes, each with the changed words marked. */
export function hiddenChangeList(changes: HiddenChange[]): HTMLElement {
  const list = document.createElement("dl");
  list.className = "mdr-hidden";
  for (const change of changes) {
    const term = document.createElement("dt");
    term.textContent = change.label;
    const detail = document.createElement("dd");
    const parts = wordDiff(change.before, change.after);
    detail.append(line(parts.before, "del"), line(parts.after, "ins"));
    list.append(term, detail);
  }
  return list;
}
