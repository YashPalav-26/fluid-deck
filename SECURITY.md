# Security Policy

Fluid Deck is a local-first bookmark library and browser extension. There is no
Fluid Deck server, no account system and no telemetry. This page describes the
security model as it exists today and how to report a vulnerability privately.

## Security model

### No backend and no telemetry

- The web app has no backend service, no sign-in and no analytics calls.
- Library data, collections, tags, preferences and reader content live in
  IndexedDB in the local browser profile, through Dexie.
- The only outbound requests are for images already stored as resource metadata:
  favicons and thumbnails load from their own origins without a referrer.
- No API keys, environment variables, tracking IDs or hidden accounts are used.

### Local storage and backups

- Anyone with access to your browser profile or device can read the library.
  Fluid Deck does not encrypt IndexedDB on disk.
- Exported JSON, HTML, Markdown and CSV files are plain files; store them
  accordingly. JSON exports include a SHA-256 checksum for integrity checking on
  import, not for confidentiality.
- The web app requests persistent browser storage and supports quarantining
  damaged records instead of deleting them, but it cannot recover data from a
  lost profile.

### Extension bridge

- The extension and web app talk over `window.postMessage` using the versioned
  `fluiddeck.capture` protocol (v1). There is no network socket or relay server.
- The web app accepts messages only from its own window and origin, only from the
  `extension` sender role, only for the expected message types, only with the
  per-tab session nonce, and only after Zod validation and a payload size cap.
- The extension allowlist uses exact origin matching for
  `http://127.0.0.1:5199`, `http://localhost:5199` and an optional HTTPS origin
  the user configures in the popup. Wildcards and parent-domain matches are not
  used.
- The extension requests `storage`, `activeTab`, `scripting`, `contextMenus`,
  `alarms` and `<all_urls>` host permission so it can capture the page you invoke
  it on. It does not collect data in the background.

### Content sanitization

- Reader View article HTML is sanitized with DOMPurify and a tag/attribute
  allowlist that removes scripts, styles, frames, forms, SVG and event handlers.
- Imported bookmark HTML is sanitized with DOMPurify before parsing.
- Captured thumbnails accept only raster data URLs (WebP/JPEG), never SVG or
  markup. Thumbnail and favicon URLs must pass HTTP(S) URL validation.
- Imported JSON is validated with Zod schemas and can be checked against the
  export checksum.

### Limits

- Fluid Deck is a single-user, pre-1.0 local tool. It does not provide
  multi-user isolation, server-side access control or at-rest encryption.
- Browser extension permissions and the browser's own origin protections are part
  of the boundary; a compromised browser profile or malicious extension is
  outside Fluid Deck's control.

## Supported versions

Fluid Deck is pre-1.0. All workspace packages are currently versioned `0.1.0`,
and no public tagged release exists yet. Security fixes land on `main`; only the
latest commit on `main` is supported. Older commits, forks and local
modifications are not supported.

## Reporting a vulnerability

Please do not report a suspected security problem in a public issue.

- Use GitHub Security Advisories: open the repository's **Security** tab and
  choose **Report a vulnerability**.
- Or email **yashpalav48@gmail.com**.

Include the affected version or commit, browser and OS, steps to reproduce the
problem, and the expected impact. Please avoid attaching real bookmark data; a
minimal example is enough.

This is a volunteer project with no bug bounty program. Reports are handled on a
best-effort basis, and no response time is guaranteed.
