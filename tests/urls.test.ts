import { describe, expect, it } from "vitest";
import { resolveUrls } from "@/lib/render/urls";

const context = { owner: "acme", repo: "docs", commit: "abc123", path: "guides/setup/index.md" };

function resolved(html: string, path = context.path): string {
  const body = document.createElement("div");
  body.innerHTML = html;
  resolveUrls(body, { ...context, path });
  return body.innerHTML;
}

describe("resolveUrls", () => {
  it("resolves relative images against the file's directory at its commit", () => {
    expect(resolved('<img src="diagram.svg">')).toBe(
      '<img src="/acme/docs/raw/abc123/guides/setup/diagram.svg">',
    );
    expect(resolved('<img src="../shared/logo.png?v=2">')).toBe(
      '<img src="/acme/docs/raw/abc123/guides/shared/logo.png?v=2">',
    );
  });

  it("resolves relative links to the file page and keeps the fragment", () => {
    expect(resolved('<a href="other.md#usage">x</a>')).toBe(
      '<a href="/acme/docs/blob/abc123/guides/setup/other.md#usage">x</a>',
    );
  });

  it("treats a leading slash as the repository root", () => {
    expect(resolved('<a href="/LICENSE">x</a>')).toBe(
      '<a href="/acme/docs/blob/abc123/LICENSE">x</a>',
    );
  });

  it("handles files at the repository root", () => {
    expect(resolved('<img src="logo.png">', "README.md")).toBe(
      '<img src="/acme/docs/raw/abc123/logo.png">',
    );
  });

  it("leaves absolute URLs and in-page anchors alone", () => {
    const html =
      '<a href="https://example.com/a">a</a><a href="#section">b</a><a href="mailto:a@example.com">c</a><img src="//cdn.example.com/x.png">';
    expect(resolved(html)).toBe(html);
  });
});
