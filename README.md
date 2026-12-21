<div align="center">

<img src="apps/web/public/favicon.svg" alt="Fluid Deck Logo" width="64" height="64" />

# Fluid Deck

**A local-first library for everything you save.**

Bookmarks, articles, repos, tools and design references — one calm deck, filed in a
browser you own. No account. No cloud. No telemetry.

[![Local first](https://img.shields.io/badge/local_first-no_cloud-18A97C?style=flat-square&labelColor=121516)](https://github.com/YashPalav-26/fluid-deck)
[![License: MIT](https://img.shields.io/badge/License-MIT-18A97C?style=flat-square&labelColor=121516)](LICENSE)
[![React 19](https://img.shields.io/badge/React-19-18A97C?style=flat-square&labelColor=121516)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-18A97C?style=flat-square&labelColor=121516)](https://www.typescriptlang.org)
[![Manifest V3](https://img.shields.io/badge/Extension-Manifest_V3-18A97C?style=flat-square&labelColor=121516)](https://developer.chrome.com/docs/extensions/develop/migrate)
[![Storage](https://img.shields.io/badge/Storage-Dexie_IndexedDB-18A97C?style=flat-square&labelColor=121516)](https://dexie.org)

</div>

---

## Why Fluid Deck?

**Your library never leaves the device.** Resources, collections, tags and
preferences live in IndexedDB through Dexie. There is no server, no sync account
and no analytics call to make.

**Capture takes one keystroke.** The Manifest V3 extension saves the current page
with its title, description, favicon and a 640×400 thumbnail. Captures wait in a
durable outbox and retry until the app acknowledges them.

**The keyboard comes first.** `⌘K` opens the palette, `/` jumps to search, and every
list, dialog and dropdown answers to arrows and Escape. Dropdowns are all one
`<AnimatedSelect />`, and the Animate UI primitives built on Motion share a single
switch: with `prefers-reduced-motion: reduce` set, all deck motion stops — no fades,
no slides, no scale.

**Durability is a feature, not a promise.** The app asks the browser for persistent
storage, reminds you when a backup is due, verifies each JSON export with SHA-256,
and quarantines damaged records instead of deleting them.

---

## Core Capabilities

| Area            | What you get                                                                                                          |
| --------------- | --------------------------------------------------------------------------------------------------------------------- |
| Capture         | MV3 extension for Chrome, Edge and Firefox; popup triage for title, collection, tags and notes; retry outbox          |
| Library         | Grid and list views, type-aware cards, drag ordering, multi-select bulk actions                                       |
| Collections     | Nested collections with parent/child paths, one resource in many collections                                          |
| Tags            | Global tags, usage counts, tag filtering from the sidebar                                                             |
| Search          | MiniSearch full-text index in a Web Worker, faceted filters for type, source, domain, date, collection and tags       |
| Import          | Netscape HTML bookmarks and Raindrop JSON; preview, duplicate resolution, resumable runs                              |
| Export          | JSON, Netscape HTML, Markdown and CSV, for everything, the current filter, a selection or one collection              |
| Durability      | Persistent storage request, backup reminder, integrity check with repair, quarantine inspector, checksum verification |
| Trash           | Soft delete, restore, and a configurable retention window with explicit purge                                         |
| Command palette | `⌘K` navigation, collections, tags, theme toggle                                                                      |
| Accessibility   | Focus-trapped dialogs, `sr-only` field mirrors, axe checks, full `prefers-reduced-motion` parity, 400% zoom support   |

---

## Architecture & Monorepo Layout

```
fluid-deck/
├── apps/
│   ├── web/                 React 19 + Vite SPA — the library UI (port 5199)
│   └── extension/           WXT extension — background, popup, capture relay
├── packages/
│   ├── core/                Domain types, Zod schemas, URL canonicalization, view state
│   ├── extension-core/      Capture protocol, outbox, metadata, thumbnails, bridge relay
│   └── ui/                  Shared UI helpers
├── e2e/                     Playwright specs — a11y, bridge, capture, import/export, search
├── docs/                    PRD, architecture notes, extension setup guide
└── package.json             pnpm workspace root and verification scripts
```

**Data path.** The web app owns the library in IndexedDB. The extension extracts
metadata, queues a capture, and hands it to the app over a versioned bridge
protocol (`fluiddeck.capture`, v1). The app validates every envelope with Zod,
deduplicates by canonical URL, and acknowledges — only then does the outbox drop
the capture.

**Shared truth.** `packages/core` holds the schemas and URL rules both sides use,
so a resource validated in the extension is valid in the app. `packages/ui` holds
only presentation helpers. Neither package touches `chrome.*` or the DOM.

---

## Demo

<div align="center">

<img src="docs/demo.gif" width="800" alt="Fluid Deck demo: a seeded library, saving a GitHub repository by hand with automatic type detection, and the collection mosaic" />

<sub>Seeded deck → saving a GitHub repo by hand → the collection mosaic. Recorded from the running app.</sub>

<br />
<br />

<img src="docs/screenshots/deck-overview.png" width="860" alt="Fluid Deck library overview in the dark theme: sidebar, filters and two rows of resource cards" />

<sub>Deck overview</sub>

<br />
<br />

<img src="docs/screenshots/collections-mosaic.png" width="860" alt="Fluid Deck collections page: Design Systems, Local-First and Web, and Developer Tools mosaic covers" />

<sub>Collections</sub>

<br />
<br />

<img src="docs/screenshots/settings-export.png" width="860" alt="Fluid Deck settings page: Appearance, Import and Export with the backup reminder and export buttons" />

<sub>Settings and export</sub>

</div>

The GIF and screenshots are generated from `scripts/demo/`, which lives outside
`apps/` and never ships in the production bundle. With `pnpm dev:web` running on
port 5199, regenerate them from the repository root:

```bash
node scripts/demo/record.mjs       # docs/demo.gif — 800px, 10 fps, 15s loop
node scripts/demo/screenshots.mjs  # docs/screenshots/*.png — 1440px, dark theme
```

Both scripts seed a deterministic 11-resource library before capturing. `record.mjs`
uses `ffmpeg` from `PATH` or falls back to Python's `imageio-ffmpeg` package.

---

## Quick Start

Requirements: **Node.js 26** (`>=26.0.0 <27`) and **pnpm 11.13.0**.

The root has no `dev` script. Start a surface directly: `pnpm dev:web` for the app,
`pnpm dev:ext` for the extension.

```bash
pnpm install
```

### Web app

```bash
pnpm dev:web
```

Vite serves the app on **http://127.0.0.1:5199** (port is strict, so a second
instance fails instead of drifting to another port). The extension bridge accepts
only `http://127.0.0.1:5199` and `http://localhost:5199`; any other host or port is
ignored on purpose.

**First run?** The empty library offers a one-click **Load sample library** button
that seeds three collections, ten curated links and their tags so you can see the
grid, sidebar and search working before you save anything of your own. It is
idempotent: running it again adds nothing. The same action lives in
**Settings → Import**.

### Browser extension

```bash
pnpm build:ext
```

This builds Chrome MV3 to `apps/extension/.output/chrome-mv3` and Firefox MV3 to
`apps/extension/.output/firefox-mv3`.

Load it in Chromium:

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Choose **Load unpacked**.
4. Select `apps/extension/.output/chrome-mv3`.
5. Keep the web app open in a tab, then press `Ctrl+Shift+S` (`⌘⇧S` on macOS) on
   any page.

For live extension development, run `pnpm dev:ext` and load the folder WXT prints.

---

## Keyboard Shortcuts

| Shortcut                     | Action                                                               |
| ---------------------------- | -------------------------------------------------------------------- |
| `Ctrl` / `⌘` + `K`           | Open or close the command palette                                    |
| `/`                          | Focus the search field (not while typing in a field)                 |
| `Esc`                        | Close the open dropdown or filter panel, clear the search draft      |
| `Esc`                        | Close the dialog when no dropdown inside it is open                  |
| `↑` / `↓`                    | Move through an open list                                            |
| `Enter`                      | Pick the highlighted option                                          |
| `Ctrl` / `⌘` + `Shift` + `S` | Save the current page (extension command, rebindable in the browser) |
| `Enter`                      | Save from the extension popup                                        |
| `Ctrl` / `⌘` + `Enter`       | Save from any popup field, notes included                            |

---

## Development & Verification Commands

Run these from the repository root.

| Command                   | What it does                                             |
| ------------------------- | -------------------------------------------------------- |
| `pnpm dev:web`            | Start the web app with Vite on `127.0.0.1:5199`          |
| `pnpm dev:ext`            | Start WXT in watch mode                                  |
| `pnpm build`              | Build every app under `apps/*`                           |
| `pnpm build:ext`          | Build Chrome MV3 and Firefox MV3 extension bundles       |
| `pnpm typecheck`          | Typecheck every workspace package                        |
| `pnpm test`               | Run the Vitest suite once                                |
| `pnpm test:e2e`           | Build, then run Playwright on Chromium, Firefox and Edge |
| `pnpm test:e2e:preview`   | Run Playwright against the production preview build      |
| `pnpm test:e2e:benchmark` | Run the benchmark Playwright project                     |
| `pnpm lint`               | Lint the workspace with ESLint                           |
| `pnpm format`             | Format the workspace with Prettier                       |

Playwright starts its own dev server on `http://127.0.0.1:5199` and reuses one that
is already running.

---

## Troubleshooting

| Symptom                                                       | Fix                                                                                     |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Capture stays queued                                          | Open the app on port `5199` in a tab and leave it loaded; the queue drains on handshake |
| Extension does nothing on `Ctrl+Shift+S`                      | Check the browser's extension shortcuts page; another extension may hold the shortcut   |
| Captures still queued after a rebuild                         | Click **Reload** on the extension card; open app tabs do not need a refresh             |
| "Storage is full" on save                                     | Settings shows usage; empty trash or delete resources, after exporting a backup         |
| "Another Fluid Deck tab is holding an older database version" | Close the other tab and reload                                                          |
| Popup collection list is empty                                | Create a collection in the app; the popup receives them on the next handshake           |

Extension logs live in the service worker console (`chrome://extensions` → the
extension card → **service worker**), prefixed `[Fluid Deck]`. Deeper setup notes:
`docs/EXTENSION_SETUP_AND_TROUBLESHOOTING.md`.

---

## Contributing

Contributions are welcome. Read `CONTRIBUTING.md` for prerequisites, local setup,
the monorepo layout, verification commands and commit conventions. In short:

```bash
pnpm install
pnpm typecheck && pnpm test && pnpm lint
```

CI runs the same checks on every push to `main` and every pull request.

---

## License

Fluid Deck is released under the [MIT License](LICENSE).

---

<div align="center">

**Fluid Deck** — save it, find it, keep it. Everything stays in your browser.

</div>
