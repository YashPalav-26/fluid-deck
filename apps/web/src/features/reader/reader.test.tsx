// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ToastProvider } from "../../contexts/toast.tsx";
import { db } from "../../persistence/db.ts";
import { createResource } from "../../repositories/resources.ts";
import { saveResourceArchive } from "../../repositories/archives.ts";
import {
  addArticleHighlight,
  getResourceArticle,
  saveResourceArticle,
} from "../../repositories/articles.ts";
import { ReaderView } from "./ReaderView.tsx";
import { applyHighlightMarks, sanitizeArticleHtml } from "./reader-utils.ts";

beforeEach(async () => {
  await db.open();
  await db.transaction("rw", [db.resources, db.resourceArticles, db.resourceArchives], async () => {
    await db.resourceArchives.clear();
    await db.resourceArticles.clear();
    await db.resources.clear();
  });
});

afterEach(async () => {
  cleanup();
  await db.resourceArchives.clear();
  await db.resourceArticles.clear();
  await db.resources.clear();
});

describe("reader sanitization", () => {
  it("strips scripts, iframes, event handlers, styles and javascript URLs", () => {
    const dirty = `
      <article>
        <p onclick="steal()">Safe text</p>
        <script>window.__xss = true</script>
        <iframe src="https://evil.example"></iframe>
        <a href="javascript:alert(1)">Bad link</a>
        <a href="https://example.com/ok">Good link</a>
        <img src="https://example.com/x.png" onerror="alert(2)" style="width:999px" />
      </article>
    `;
    const clean = sanitizeArticleHtml(dirty);
    expect(clean).toContain("Safe text");
    expect(clean).toContain('href="https://example.com/ok"');
    expect(clean).not.toContain("<script");
    expect(clean).not.toContain("<iframe");
    expect(clean).not.toContain("onclick");
    expect(clean).not.toContain("onerror");
    expect(clean).not.toContain("javascript:");
    expect(clean).not.toContain("style=");
  });

  it("wraps stored highlight text in mark elements", () => {
    const root = document.createElement("div");
    root.innerHTML = "<p>Alpha beta gamma. beta again.</p>";
    applyHighlightMarks(root, [
      { id: "h1", text: "beta", createdAt: 1 },
      { id: "h2", text: "beta", createdAt: 2 },
    ]);
    expect(root.textContent).toBe("Alpha beta gamma. beta again.");
    const marks = root.querySelectorAll("mark[data-highlight-id]");
    expect(marks).toHaveLength(2);
    expect([...marks].map((mark) => mark.textContent)).toEqual(["beta", "beta"]);
  });
});

describe("ReaderView", () => {
  it("renders sanitized article HTML, reading time and persisted highlights", async () => {
    const { resource } = await createResource(db, {
      url: "https://example.com/read",
      title: "A Clean Article",
    });
    await saveResourceArticle(db, resource.id, {
      articleText: "Alpha beta gamma sentence.",
      articleHtml:
        "<p>Alpha beta gamma sentence.</p><script>window.__xss=1</script><img src='x' onerror='alert(1)'>",
      byline: "Ada Lovelace",
      siteName: "Example",
      wordCount: 4,
    });
    await addArticleHighlight(db, resource.id, { text: "beta", note: "Remember this" });

    render(
      <ToastProvider>
        <ReaderView resource={resource} open={true} onOpenChange={() => undefined} />
      </ToastProvider>,
    );

    expect(await screen.findByText("A Clean Article")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("reader-content")).toBeInTheDocument());
    expect(screen.getByText(/min read/)).toBeInTheDocument();
    expect(screen.getByText("Remember this")).toBeInTheDocument();
    await waitFor(() => {
      const mark = document.querySelector("mark[data-highlight-id]");
      expect(mark?.textContent).toBe("beta");
    });
    expect(document.querySelector("script")).toBeNull();
    expect(document.querySelector("img[onerror]")).toBeNull();
  });

  it("shows the Archived HTML badge and renders a locked-down sandboxed snapshot", async () => {
    const { resource } = await createResource(db, {
      url: "https://example.com/offline",
      title: "Offline Copy",
    });
    await saveResourceArticle(db, resource.id, {
      articleText: "Reader text stays available.",
      articleHtml: "<p>Reader text stays available.</p>",
      wordCount: 4,
    });
    await saveResourceArchive(db, resource.id, {
      htmlSnapshot:
        "<!doctype html><html><body><p>Offline snapshot text</p><script>window.__xss=1</script><img src='x' onerror='alert(1)'></body></html>",
      sourceUrl: resource.url,
    });

    render(
      <ToastProvider>
        <ReaderView resource={resource} open={true} onOpenChange={() => undefined} />
      </ToastProvider>,
    );

    expect(await screen.findByText("Archived HTML")).toBeInTheDocument();
    expect(screen.queryByTestId("archive-snapshot")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View snapshot" }));

    const frame = await screen.findByTitle("Archived HTML snapshot");
    expect(frame).toHaveAttribute("sandbox", "");
    expect(frame).not.toHaveAttribute("allow-scripts");
    expect(frame).not.toHaveAttribute("allow-same-origin");
    const srcDoc = frame.getAttribute("srcdoc") ?? "";
    expect(srcDoc).toContain("Offline snapshot text");
    expect(srcDoc).not.toContain("<script");
    expect(srcDoc).not.toContain("onerror");
  });

  it("saves a new highlight from selected text and persists it", async () => {
    const { resource } = await createResource(db, {
      url: "https://example.com/select",
      title: "Selectable Article",
    });
    await saveResourceArticle(db, resource.id, {
      articleText: "The quick brown fox jumps over the lazy dog.",
      articleHtml: "<p>The quick brown fox jumps over the lazy dog.</p>",
      wordCount: 9,
    });

    render(
      <ToastProvider>
        <ReaderView resource={resource} open={true} onOpenChange={() => undefined} />
      </ToastProvider>,
    );

    const content = await screen.findByTestId("reader-content");
    const paragraph = content.querySelector("p")!;
    const range = document.createRange();
    const textNode = paragraph.firstChild!;
    range.setStart(textNode, 4);
    range.setEnd(textNode, 9); // "quick"
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    fireEvent.mouseUp(content);

    fireEvent.click(await screen.findByRole("button", { name: "Highlight" }));
    fireEvent.change(screen.getByLabelText("Highlight note"), { target: { value: "Speed" } });
    fireEvent.click(screen.getByRole("button", { name: "Save highlight" }));

    await waitFor(async () => {
      const stored = await getResourceArticle(db, resource.id);
      expect(stored?.highlights).toHaveLength(1);
      expect(stored?.highlights[0]?.text).toBe("quick");
      expect(stored?.highlights[0]?.note).toBe("Speed");
    });
    await waitFor(() => {
      expect(document.querySelector("mark[data-highlight-id]")?.textContent).toBe("quick");
    });

    // Deleting the highlight removes it from storage.
    fireEvent.click(screen.getByRole("button", { name: /Delete highlight/ }));
    await waitFor(async () => {
      const stored = await getResourceArticle(db, resource.id);
      expect(stored?.highlights).toEqual([]);
    });
  });

  it("offers a paste article text fallback when no article exists", async () => {
    const { resource } = await createResource(db, {
      url: "https://example.com/share",
      title: "Shared Link",
    });

    render(
      <ToastProvider>
        <ReaderView resource={resource} open={true} onOpenChange={() => undefined} />
      </ToastProvider>,
    );

    const textarea = await screen.findByLabelText("Paste article text");
    fireEvent.change(textarea, { target: { value: "Pasted article body text." } });
    fireEvent.click(screen.getByRole("button", { name: "Save article text" }));

    await waitFor(async () => {
      const stored = await getResourceArticle(db, resource.id);
      expect(stored?.articleText).toBe("Pasted article body text.");
      expect(stored?.wordCount).toBe(4);
    });
  });
});
