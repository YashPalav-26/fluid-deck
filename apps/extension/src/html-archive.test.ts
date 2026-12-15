// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { MAX_ARCHIVE_BYTES } from "@fluid-deck/core";
import { createOfflineArchive, serializeOfflineDocument, utf8ByteLength } from "./html-archive.ts";

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

describe("offline HTML snapshot serializer", () => {
  it("strips executable markup and inline handlers while resolving relative URLs", () => {
    const doc = parse(`<!doctype html><html><head>
      <base href="https://example.com/docs/guide/">
      <title>Snapshot</title>
      <style>.article { color: red; }</style>
      <link rel="stylesheet" href="/assets/site.css">
    </head><body>
      <article class="article" onclick="steal()">
        <h1>Offline copy</h1>
        <img src="../img/logo.png" onerror="steal()" alt="Logo">
        <a href="/next?x=1">Next</a>
        <script>window.__xss = 1</script>
        <noscript><b>No script</b></noscript>
        <iframe src="https://ads.example/frame"></iframe>
        <object data="https://ads.example/object"></object>
        <embed src="https://ads.example/embed">
      </article>
    </body></html>`);

    const html = serializeOfflineDocument(doc);
    const out = parse(html);

    expect(out.querySelector("script")).toBeNull();
    expect(out.querySelector("noscript")).toBeNull();
    expect(out.querySelector("iframe")).toBeNull();
    expect(out.querySelector("object")).toBeNull();
    expect(out.querySelector("embed")).toBeNull();
    expect(out.querySelector("[onclick]")).toBeNull();
    expect(out.querySelector("[onerror]")).toBeNull();
    expect(out.querySelector("img")?.getAttribute("src")).toBe(
      "https://example.com/docs/img/logo.png",
    );
    expect(out.querySelector("a")?.getAttribute("href")).toBe("https://example.com/next?x=1");
    expect(out.querySelector("style")?.textContent).toContain("color: red");
    expect(out.querySelector('link[rel="stylesheet"]')).toBeNull();
  });

  it("returns archiveHtml under the cap and a truncation reason over it", () => {
    const doc = parse("<!doctype html><html><body><p>Small snapshot</p></body></html>");
    const ok = createOfflineArchive(doc);
    expect(ok.archiveHtml).toContain("Small snapshot");
    expect(ok.archiveTruncatedReason).toBeUndefined();
    expect(utf8ByteLength(ok.archiveHtml!)).toBeLessThanOrEqual(MAX_ARCHIVE_BYTES);

    const capped = createOfflineArchive(doc, 10);
    expect(capped.archiveHtml).toBeUndefined();
    expect(capped.archiveTruncatedReason).toBe("size_cap_exceeded");
  });
});
