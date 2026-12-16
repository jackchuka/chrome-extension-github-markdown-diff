import type { UrlContext } from "./urls";

type Source = string[] | null | Set<() => void>;

const sources = new Map<string, Source>();

/**
 * The new version of a file, split into lines. A hunk shows only part of a
 * Markdown block (front matter, a table, a code fence...), and the whole file is
 * what tells which block a line belongs to. Returns undefined while the file is
 * loading and calls `onLoad` once it is in; null when it could not be loaded.
 */
export function loadSource(context: UrlContext, onLoad: () => void): string[] | null | undefined {
  const path = context.path.split("/").map(encodeURIComponent).join("/");
  const url = `/${context.owner}/${context.repo}/raw/${context.commit}/${path}`;
  const source = sources.get(url);
  // Each caller retries by asking again, so a callback queued on every ask
  // would multiply with each file that comes in; a set runs it once per load.
  if (source instanceof Set) {
    source.add(onLoad);
    return undefined;
  }
  if (source !== undefined) return source;
  const waiting = new Set([onLoad]);
  sources.set(url, waiting);
  // github.com redirects to raw.githubusercontent.com, which allows any origin
  // but not credentials, so the request must keep the default credentials mode.
  void fetch(url)
    .then((response) => (response.ok ? response.text() : null))
    .catch(() => null)
    .then((text) => {
      sources.set(url, text === null ? null : text.split(/\r?\n/));
      for (const callback of waiting) callback();
    });
  return undefined;
}
