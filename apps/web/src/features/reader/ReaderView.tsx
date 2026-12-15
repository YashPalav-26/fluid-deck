/**
 * Distraction-free Reader View (Stage 1 — Features #2 & #3).
 *
 * Renders sanitized article HTML (DOMPurify) or pasted plain text with
 * Verdigris & Obsidian typography, a reading-time estimate and S/M/L font
 * sizes. Selected text opens a compact Highlight action with an optional note;
 * highlights persist on `resourceArticles.highlights` and render as `<mark>`.
 * Links captured without extension HTML (mobile `/share`) use the paste fallback.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Copy, Type, X } from "lucide-react";
import type { Resource, ResourceArchive, ResourceArticle } from "@fluid-deck/core";
import { cn } from "@fluid-deck/ui";
import { DialogShell } from "../dialogs/DialogShell.tsx";
import { Button } from "../../components/ui/Button.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { useToast } from "../../contexts/toast.tsx";
import { db } from "../../persistence/db.ts";
import { getResourceArchive } from "../../repositories/archives.ts";
import {
  addArticleHighlight,
  countArticleWords,
  deleteArticleHighlight,
  getResourceArticle,
  saveResourceArticle,
} from "../../repositories/articles.ts";
import { syncResource } from "../../services/search.ts";
import {
  applyHighlightMarks,
  normalizeSelectionText,
  readingTimeMinutes,
  sanitizeArchiveSnapshot,
  sanitizeArticleHtml,
  splitParagraphs,
} from "./reader-utils.ts";

const FONT_STORAGE_KEY = "fluid-deck:reader-font-size";
type FontSize = "S" | "M" | "L";

const FONT_CLASS: Record<FontSize, string> = {
  S: "text-[15px] leading-7",
  M: "text-[17px] leading-8",
  L: "text-[20px] leading-9",
};

function readStoredFontSize(): FontSize {
  try {
    const value = window.localStorage.getItem(FONT_STORAGE_KEY);
    if (value === "S" || value === "M" || value === "L") return value;
  } catch {
    // Private mode / blocked storage: keep the default.
  }
  return "M";
}

function storeFontSize(value: FontSize): void {
  try {
    window.localStorage.setItem(FONT_STORAGE_KEY, value);
  } catch {
    // Non-fatal: the toggle still works for this session.
  }
}

interface ReaderViewProps {
  resource: Resource | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ReaderView({ resource, open, onOpenChange }: ReaderViewProps) {
  const { pushToast } = useToast();
  const resourceId = resource?.id ?? null;
  const [article, setArticle] = useState<ResourceArticle | null>(null);
  const [archive, setArchive] = useState<ResourceArchive | null>(null);
  const [snapshotOpen, setSnapshotOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [fontSize, setFontSize] = useState<FontSize>(() => readStoredFontSize());
  const [selection, setSelection] = useState<{ text: string; x: number; y: number } | null>(null);
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || resourceId === null) return;
    let cancelled = false;
    setLoading(true);
    setSelection(null);
    setNote("");
    setNoteOpen(false);
    setPasteText("");
    setSnapshotOpen(false);
    void (async () => {
      try {
        const row = await getResourceArticle(db, resourceId);
        const archiveRow = await getResourceArchive(db, resourceId).catch(() => null);
        if (cancelled) return;
        setArticle(row);
        setArchive(archiveRow);
        setPasteOpen(
          row === null || (row.articleText.trim() === "" && row.articleHtml.trim() === ""),
        );
      } catch {
        if (cancelled) return;
        setArticle(null);
        setArchive(null);
        setPasteOpen(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, resourceId]);

  const sanitizedHtml = useMemo(
    () => sanitizeArticleHtml(article?.articleHtml ?? ""),
    [article?.articleHtml],
  );
  const sanitizedSnapshot = useMemo(
    () => (archive === null ? "" : sanitizeArchiveSnapshot(archive.htmlSnapshot)),
    [archive],
  );
  const plainText = article?.articleText.trim() ?? "";
  const hasContent = Boolean(article && (sanitizedHtml !== "" || plainText !== ""));

  // Apply persisted highlights after the sanitized content is in the DOM.
  useEffect(() => {
    const el = contentRef.current;
    if (!el || !article) return;
    applyHighlightMarks(el, article.highlights);
  }, [article, sanitizedHtml, loading]);

  const changeFontSize = (next: FontSize) => {
    setFontSize(next);
    storeFontSize(next);
  };

  const handleSelectionEnd = () => {
    const el = contentRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
      setSelection(null);
      setNoteOpen(false);
      return;
    }
    const anchor = sel.anchorNode;
    const focus = sel.focusNode;
    if (!anchor || !focus || !el.contains(anchor) || !el.contains(focus)) return;
    const text = normalizeSelectionText(sel.toString());
    if (text === "" || text.length > 20_000) return;
    const range = sel.getRangeAt(0);
    let rect = { left: 0, top: 8, width: 0 };
    try {
      if (typeof range.getBoundingClientRect === "function") rect = range.getBoundingClientRect();
    } catch {
      // Some embedded engines lack range rects; the action still opens.
    }
    setSelection({
      text,
      x: rect.left + rect.width / 2,
      y: Math.max(8, rect.top - 8),
    });
    setNote("");
    setNoteOpen(false);
  };

  const saveSelectionHighlight = async () => {
    if (!resource || !selection) return;
    try {
      const updated = await addArticleHighlight(db, resource.id, {
        text: selection.text,
        ...(note.trim() === "" ? {} : { note: note.trim() }),
      });
      setArticle(updated);
      setSelection(null);
      setNote("");
      setNoteOpen(false);
      window.getSelection()?.removeAllRanges();
      pushToast("Highlight saved");
    } catch {
      pushToast("Could not save highlight");
    }
  };

  const handleDeleteHighlight = async (highlightId: string) => {
    if (!resource) return;
    try {
      const updated = await deleteArticleHighlight(db, resource.id, highlightId);
      if (updated) setArticle(updated);
      pushToast("Highlight deleted");
    } catch {
      pushToast("Could not delete highlight");
    }
  };

  const handleCopyHighlight = async (text: string, noteText?: string) => {
    const payload = noteText ? `${text}\n\n${noteText}` : text;
    try {
      await navigator.clipboard.writeText(payload);
      pushToast("Copied highlight");
    } catch {
      pushToast("Could not copy highlight");
    }
  };

  const handleSavePaste = async () => {
    if (!resource) return;
    const text = pasteText.trim();
    if (text === "") return;
    try {
      const updated = await saveResourceArticle(
        db,
        resource.id,
        {
          articleText: text,
          articleHtml: "",
          byline: article?.byline ?? "",
          siteName: article?.siteName ?? resource.domain,
          wordCount: countArticleWords(text),
        },
        { replaceContent: true },
      );
      setArticle(updated);
      setPasteOpen(false);
      setPasteText("");
      pushToast("Article saved");
      // Article text is indexed by MiniSearch; keep the index in sync.
      void syncResource(db, resource);
    } catch {
      pushToast("Could not save article text");
    }
  };

  const metaLine = article
    ? [article.byline, article.siteName].filter((value) => value !== "").join(" · ")
    : "";

  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={resource?.title || "Reader view"}
      description={metaLine || undefined}
      height="full"
      size="reader"
    >
      {loading ? (
        <p role="status" className="text-sm text-ink-2">
          Loading article…
        </p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
            {hasContent && article ? (
              <span className="text-xs text-ink-3">
                {readingTimeMinutes(article.wordCount, article.articleText)} min read
              </span>
            ) : null}
            {archive ? (
              <span
                data-testid="archive-badge"
                className="rounded-full border border-accent/40 bg-accent-soft px-2 py-0.5 text-xs text-ink"
              >
                Archived HTML
              </span>
            ) : null}
            <div
              role="group"
              aria-label="Reader font size"
              className="ml-auto flex items-center gap-1"
            >
              <Type aria-hidden="true" className="mr-1 h-3.5 w-3.5 text-ink-3" strokeWidth={1.75} />
              {(["S", "M", "L"] as const).map((size) => (
                <button
                  key={size}
                  type="button"
                  aria-label={`Font size ${size}`}
                  aria-pressed={fontSize === size}
                  onClick={() => changeFontSize(size)}
                  className={cn(
                    "h-7 min-w-7 rounded-control px-1.5 text-xs font-medium transition-colors duration-[120ms] ease-deck",
                    fontSize === size
                      ? "bg-accent-soft text-accent"
                      : "text-ink-2 hover:bg-hover hover:text-ink",
                  )}
                >
                  {size}
                </button>
              ))}
            </div>
            {archive ? (
              <Button
                variant="secondary"
                size="sm"
                aria-pressed={snapshotOpen}
                onClick={() => setSnapshotOpen((value) => !value)}
              >
                View snapshot
              </Button>
            ) : null}
            {hasContent ? (
              <Button variant="secondary" size="sm" onClick={() => setPasteOpen((value) => !value)}>
                {pasteOpen ? "Close paste" : "Paste article text"}
              </Button>
            ) : null}
          </div>

          {archive && snapshotOpen ? (
            <div
              data-testid="archive-snapshot"
              className="overflow-hidden rounded-card border border-line bg-surface"
            >
              <iframe
                title="Archived HTML snapshot"
                sandbox=""
                srcDoc={sanitizedSnapshot}
                referrerPolicy="no-referrer"
                className="h-[60dvh] w-full bg-white"
              />
            </div>
          ) : null}

          {pasteOpen ? (
            <div className="space-y-2 rounded-card border border-line bg-raised p-3">
              <label htmlFor="reader-paste-text" className="text-sm font-medium text-ink">
                Paste article text
              </label>
              <p className="text-xs text-ink-3">
                This link was saved without page HTML. Paste the article text to read and highlight
                it here.
              </p>
              <textarea
                id="reader-paste-text"
                aria-label="Paste article text"
                value={pasteText}
                onChange={(event) => setPasteText(event.target.value)}
                rows={6}
                placeholder="Paste the article text here…"
                className="w-full rounded-control border border-line-field bg-surface p-2.5 text-sm text-ink placeholder:text-ink-3 focus-visible:border-accent focus-visible:ring-[3px] focus-visible:ring-accent/20 focus-visible:outline-none"
              />
              <div className="flex items-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={pasteText.trim() === ""}
                  onClick={() => void handleSavePaste()}
                >
                  Save article text
                </Button>
                {hasContent ? (
                  <Button variant="secondary" size="sm" onClick={() => setPasteOpen(false)}>
                    Cancel
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}

          {hasContent && article ? (
            <div
              ref={contentRef}
              data-testid="reader-content"
              onMouseUp={handleSelectionEnd}
              className={cn(
                "reader-content max-h-[60dvh] overflow-auto pr-1 font-sans text-ink",
                FONT_CLASS[fontSize],
                "[&_h1]:mb-4 [&_h1]:text-2xl [&_h1]:font-semibold [&_h1]:tracking-[-0.02em]",
                "[&_h2]:mt-6 [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:tracking-[-0.01em]",
                "[&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-semibold",
                "[&_p]:mb-4 [&_p]:text-ink-2",
                "[&_a]:text-accent [&_a]:underline [&_a]:underline-offset-2",
                "[&_blockquote]:my-4 [&_blockquote]:border-l-2 [&_blockquote]:border-accent/60 [&_blockquote]:pl-4 [&_blockquote]:text-ink-2 [&_blockquote]:italic",
                "[&_pre]:my-4 [&_pre]:overflow-auto [&_pre]:rounded-control [&_pre]:bg-raised [&_pre]:p-3 [&_pre]:font-mono [&_pre]:text-sm",
                "[&_code]:font-mono [&_code]:text-sm",
                "[&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:pl-6",
                "[&_img]:my-4 [&_img]:max-w-full [&_img]:rounded-card",
                "[&_mark]:rounded-[2px] [&_mark]:bg-accent/25 [&_mark]:px-0.5 [&_mark]:text-ink",
              )}
            >
              {sanitizedHtml !== "" ? (
                <div dangerouslySetInnerHTML={{ __html: sanitizedHtml }} />
              ) : (
                splitParagraphs(article.articleText).map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))
              )}
            </div>
          ) : null}

          {selection ? (
            <div
              role="group"
              aria-label="Highlight selection"
              style={{ position: "fixed", left: selection.x, top: selection.y }}
              className="z-[calc(var(--z-dialog)+1)] w-64 -translate-x-1/2 -translate-y-full rounded-card border border-line bg-surface p-2 shadow-popover"
            >
              {noteOpen ? (
                <div className="space-y-2">
                  <input
                    aria-label="Highlight note"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder="Optional note"
                    className="h-8 w-full rounded-control border border-line-field bg-surface px-2 text-xs text-ink placeholder:text-ink-3 focus-visible:border-accent focus-visible:outline-none"
                  />
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => void saveSelectionHighlight()}
                    >
                      Save highlight
                    </Button>
                    <IconButton
                      aria-label="Cancel highlight"
                      onClick={() => {
                        setSelection(null);
                        setNoteOpen(false);
                        setNote("");
                      }}
                    >
                      <X aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </IconButton>
                  </div>
                </div>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  onClick={() => setNoteOpen(true)}
                >
                  <BookOpen aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Highlight
                </Button>
              )}
            </div>
          ) : null}

          {article && article.highlights.length > 0 ? (
            <section aria-label="Highlights" className="space-y-2 border-t border-line pt-3">
              <h3 className="text-xs font-semibold tracking-wide text-ink-3 uppercase">
                Highlights
              </h3>
              <ul className="space-y-2">
                {article.highlights.map((highlight) => (
                  <li
                    key={highlight.id}
                    className="flex items-start gap-2 rounded-control border border-line bg-raised p-2"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-sm text-ink">{highlight.text}</p>
                      {highlight.note ? (
                        <p className="text-xs text-ink-2">{highlight.note}</p>
                      ) : null}
                    </div>
                    <IconButton
                      aria-label={`Copy highlight: ${highlight.text.slice(0, 40)}`}
                      onClick={() => void handleCopyHighlight(highlight.text, highlight.note)}
                    >
                      <Copy aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </IconButton>
                    <IconButton
                      aria-label={`Delete highlight: ${highlight.text.slice(0, 40)}`}
                      tone="danger"
                      onClick={() => void handleDeleteHighlight(highlight.id)}
                    >
                      <X aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </DialogShell>
  );
}
