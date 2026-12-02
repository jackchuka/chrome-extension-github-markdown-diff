import DOMPurify from "dompurify";

export function sanitize(html: string): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "option", "iframe"],
    FORBID_ATTR: ["style", "class", "id", "name"],
  });
}
