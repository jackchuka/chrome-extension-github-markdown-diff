import { afterEach, describe, expect, it, vi } from "vitest";
import { loadSource } from "@/lib/render/source";

const context = { owner: "acme", repo: "docs", commit: "def456", path: "README.md" };

afterEach(() => vi.unstubAllGlobals());

describe("loadSource", () => {
  it("calls back once per load however often it is asked while loading", async () => {
    let respond!: (response: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => (respond = resolve))),
    );
    const onLoad = vi.fn();
    for (let i = 0; i < 5; i++) expect(loadSource(context, onLoad)).toBeUndefined();

    respond(new Response("# Title\nbody"));
    await vi.waitFor(() => expect(loadSource(context, onLoad)).toEqual(["# Title", "body"]));
    await new Promise((resolve) => setTimeout(resolve));
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
