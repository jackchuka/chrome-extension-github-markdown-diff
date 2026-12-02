export interface UrlContext {
  owner: string;
  repo: string;
  /** Commit the relative paths are resolved against. */
  commit: string;
  /** Repository path of the Markdown file being rendered. */
  path: string;
}

const ABSOLUTE = /^([a-z][a-z0-9+.-]*:|\/\/|#)/i;

function resolve(value: string | null, context: UrlContext): URL | null {
  if (!value || ABSOLUTE.test(value)) return null;
  const directory = context.path.split("/").slice(0, -1).map(encodeURIComponent).join("/");
  const base = value.startsWith("/") || !directory ? "https://x/" : `https://x/${directory}/`;
  return new URL(value, base);
}

/** Points relative image and link targets at the file's own commit instead of the pull request URL. */
export function resolveUrls(body: ParentNode, context: UrlContext): void {
  const prefix = `/${context.owner}/${context.repo}`;
  for (const image of body.querySelectorAll("img[src]")) {
    const url = resolve(image.getAttribute("src"), context);
    if (url)
      image.setAttribute("src", `${prefix}/raw/${context.commit}${url.pathname}${url.search}`);
  }
  for (const link of body.querySelectorAll("a[href]")) {
    const url = resolve(link.getAttribute("href"), context);
    if (url)
      link.setAttribute(
        "href",
        `${prefix}/blob/${context.commit}${url.pathname}${url.search}${url.hash}`,
      );
  }
}
