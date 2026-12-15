// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { extractReadableArticle } from "./article-extraction.ts";

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

describe("extractReadableArticle", () => {
  it("extracts clean article text/HTML and strips unsafe markup", () => {
    const paragraph =
      "This is a long-form article paragraph with enough words to pass the readability threshold. ".repeat(
        4,
      );
    const doc = parse(`<!doctype html><html><head><title>Story</title></head><body>
      <nav>Home About Contact</nav>
      <article>
        <h1>Story</h1>
        <p>${paragraph}</p>
        <script>window.__xss = 1</script>
      </article>
      <footer>Footer</footer>
    </body></html>`);

    const article = extractReadableArticle(doc);
    expect(article).not.toBeNull();
    expect(article!.articleText).toContain("long-form article paragraph");
    expect(article!.articleHtml).not.toContain("<script");
    expect(article!.wordCount).toBeGreaterThan(20);
    expect(article!.articleText.length).toBeLessThanOrEqual(250 * 1024);
  });

  it("returns null for non-article pages", () => {
    const doc = parse("<!doctype html><html><body><div id='app'></div></body></html>");
    expect(extractReadableArticle(doc)).toBeNull();
  });
});
