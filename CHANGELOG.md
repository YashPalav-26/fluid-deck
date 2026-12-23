# Changelog

All notable changes to Fluid Deck are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Fluid Deck is pre-1.0 and follows [Semantic Versioning](https://semver.org/).

No public release has been tagged yet. `0.1.0` is the current unreleased
baseline in `package.json`; everything below is gathered under `[Unreleased]`
until the first tag is created.

## [Unreleased]

### Added

- Local-first library web app: grid and list views, type-aware resource cards,
  collections with mosaic covers, tags, multi-select bulk actions, a command
  palette, keyboard shortcuts, dark/light OKLCH Verdigris themes and full
  `prefers-reduced-motion` parity.
- Manifest V3 browser extension for Chrome, Edge and Firefox: one-keystroke page
  capture, metadata extraction with deterministic type detection, 640×400
  screenshot capture, a durable retrying outbox, popup preview and triage with
  collection/tag/notes overrides, a context menu and a versioned bridge with
  origin and nonce checks.
- Full-text search: MiniSearch index in a Web Worker, faceted filters for type,
  source, domain, date, collection, tags and unorganized items, relevance sort,
  captured article body indexing, and a Reader View with sanitized HTML and
  persisted highlights.
- Capture inbox with Dated (live unorganized captures) and Linked (filed
  resources) tabs, a 50-item window with Show more, and a lightweight unorganized
  count badge.
- Import for Netscape HTML bookmarks and Raindrop JSON: folder trees, read-only
  preview, per-URL duplicate resolution, resumable checkpointed runs with
  SHA-256 file fingerprints, and validation warnings.
- Export in JSON (SHA-256 checksum and optional captured thumbnails), Netscape
  HTML, Markdown and CSV, scoped to everything, the current filter, a selection
  or one collection, with optional collection flattening.
- Large-export estimate and warning, chunked JSON serialization and a checksum
  size cap so large backups stay bounded in memory.
- Durability and recovery: persistent-storage request, backup reminders, integrity
  check and repair, quarantine inspector, trash with configurable retention,
  purge-expired and empty-trash actions.
- Idempotent one-click sample library from the empty state and Settings → Import.
- Installable PWA with manifest icons, offline service worker, Web Share Target
  handling and an install/offline card in Settings.
- GitHub-aware metadata: repo identity fallback on cards and collection tiles,
  cleaned titles and duplicate-description hiding, rule-based resource type
  detection with backfill for existing bookmarks.
- Deterministic OKLCH cover palette persisted per resource, including export,
  import and backfill support.
- Touch and narrow-screen controls reveal selection checkboxes and quick actions
  without hover, with 44×44 px tap targets.
- Project trust files and tooling: MIT license, contributing guide,
  issue/PR templates, CI workflow, demo recording scripts and README GIF and
  screenshots.

### Changed

- Browse and export share one filter/sort chain and one resource selection path,
  so exports match the visible grid.
- Query invalidation uses shared helpers across collection, import, assignment
  and settings repair paths.
- The search worker builds its index in bounded batches and releases its snapshot
  after the build; exported JSON is serialized in chunks.
- Capture content script stays metadata-only; Readability is injected only for a
  full capture, and the popup preview stays metadata-only.
- Boot integrity checks and type backfill run after paint, deferred to idle and
  gated behind a versioned flag; sidebar collection badges and the inbox badge
  read count-only queries.
- Inbox Dated now lists only live unorganized resources, and Linked lists filed
  resources.
- Settings and appearance panels reuse the shared animated primitives and a
  single focus treatment for fields.

### Fixed

- Dialog focus returns to the opener on close; import errors and completion
  summaries take focus instead of falling to the body.
- Export failures are announced, large exports warn before download, and JSON
  checksums are verified on import.
- Derived queries refresh after import and after repair actions; trash counts and
  retention values are validated before saving.
- Pending search index sync stays durable and replays when the index returns.
- GitHub collection tiles skip legacy screenshots and og:images and use the
  deterministic cover instead.
- Popup queued notice clears when a capture retries; context menu registration is
  idempotent.
- Accessibility fixes: correct resource card heading level, higher facet count
  contrast, one stable search live region.

### Removed

- Experimental offline HTML archive snapshots and the archive store (schema v5
  drops it) before the first public release.
- Unused dependencies and dead helpers: `sonner`, the duplicate
  `axe-playwright` dev dependency, the shared `Button` helper in `packages/ui`
  and the unused shadcn configuration.
