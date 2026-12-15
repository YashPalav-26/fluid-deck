/**
 * Stage 1 — Feature #4: opt-in single-file HTML snapshot serializer.
 *
 * Runs on a clone of the live page so the page itself is never mutated. The
 * snapshot is self-contained HTML: executable elements and inline handlers are
 * removed, relative URLs are absolutized against the page base, and accessible
 * same-origin stylesheets are inlined. Oversized snapshots are skipped by the
 * caller with a reason so the bookmark and Reader View text still save.
 */
import { MAX_ARCHIVE_BYTES } from "@fluid-deck/core";

export interface OfflineArchiveResult {
  archiveHtml?: string;
  archiveTruncatedReason?: string;
}

const FORBIDDEN_TAGS = "script,noscript,iframe,object,embed";
const URL_ATTRS = new Set(["src", "href"]);

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function collectStylesheetRules(document: Document): string[] {
  const rules: string[] = [];
  let sheets: CSSStyleSheet[] = [];
  try {
    sheets = Array.from(document.styleSheets);
  } catch {
    return rules;
  }
  for (const sheet of sheets) {
    const owner = sheet.ownerNode as Element | null;
    // Inline <style> tags are already in the clone; only external sheets need inlining.
    if (owner !== null && owner.tagName.toLowerCase() === "style") continue;
    try {
      // Reading cssRules throws for a cross-origin stylesheet; skip it.
      const cssRules = Array.from(sheet.cssRules);
      for (const rule of cssRules) rules.push(rule.cssText);
    } catch {
      // Inaccessible cross-origin sheet: leave it out of the self-contained copy.
    }
  }
  return rules;
}

export function serializeOfflineDocument(document: Document): string {
  const baseUri = document.baseURI || document.documentElement?.baseURI || "";
  const cssRules = collectStylesheetRules(document);
  const clone = document.cloneNode(true) as Document;

  for (const element of Array.from(clone.querySelectorAll(FORBIDDEN_TAGS))) {
    element.remove();
  }

  for (const element of Array.from(clone.querySelectorAll("*"))) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      if (name.startsWith("on") || name === "srcdoc") {
        element.removeAttribute(attribute.name);
        continue;
      }
      if (!URL_ATTRS.has(name)) continue;
      const value = attribute.value.trim();
      if (/^\s*javascript:/i.test(value)) {
        element.removeAttribute(attribute.name);
        continue;
      }
      if (value === "") continue;
      try {
        attribute.value = new URL(value, baseUri).href;
      } catch {
        element.removeAttribute(attribute.name);
      }
    }
  }

  // Stylesheet links are replaced by one inline copy of every rule we could
  // read, so the snapshot does not depend on the network.
  for (const element of Array.from(clone.querySelectorAll("link"))) {
    const rel = (element.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
    if (rel.includes("stylesheet")) element.remove();
  }
  for (const element of Array.from(clone.querySelectorAll("base"))) {
    element.remove();
  }
  if (cssRules.length > 0) {
    const style = clone.createElement("style");
    style.textContent = cssRules.join("\n");
    const head = clone.head ?? clone.createElement("head");
    if (!clone.head) clone.documentElement.insertBefore(head, clone.documentElement.firstChild);
    head.appendChild(style);
  }

  const root = clone.documentElement?.outerHTML ?? "";
  return `<!doctype html>\n${root}`;
}

export function createOfflineArchive(
  document: Document,
  maxBytes: number = MAX_ARCHIVE_BYTES,
): OfflineArchiveResult {
  try {
    const html = serializeOfflineDocument(document);
    if (utf8ByteLength(html) > maxBytes) return { archiveTruncatedReason: "size_cap_exceeded" };
    return { archiveHtml: html };
  } catch {
    // Malformed DOM or serialization refusal: save the bookmark without a snapshot.
    return {};
  }
}
