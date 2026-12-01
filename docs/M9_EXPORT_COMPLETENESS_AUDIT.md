# M9 WS-B - Export Completeness Audit

*Date: 2026-12-01 - Scope: export scope coverage (Current Filter, Selected), the
flatten-collections option, and the UI/service work they need. Audit only; the changes are
recorded in `docs/M9_EXPORT_COMPLETENESS_IMPLEMENTATION_REPORT.md`.*

## 1. Method

- Read the requirements: `PRODUCT_REQUIREMENTS_DOCUMENT.md` FR-IEX-004/005/006 and Journey 8,
  `M9_IMPLEMENTATION_PLAN.md` §5 (M9-020..023), and the Sprint 7 plan/closure material.
- Read the shipped export stack end to end: `export/source.ts` (scope selection, relations,
  snapshot), `export/json.ts`, `export/formats.ts` (HTML/Markdown/CSV), `ExportDialog.tsx`,
  `SettingsPage.tsx`, `App.tsx`, `ResourceGrid.tsx`, `ResourceCard.tsx`,
  `services/library.ts` and `services/search.ts`.
- Read the existing tests: `export/json.test.ts`, `export/formats.test.ts`,
  `ExportDialog.test.tsx`, `e2e/import-export.spec.ts`, `e2e/import-screens.spec.ts`.

## 2. Requirement traceability

| Requirement | Code that claims it | State before WS-B |
| --- | --- | --- |
| FR-IEX-004: four formats, full fidelity | `export/json.ts`, `export/formats.ts` | **Met** (JSON, Netscape HTML, Markdown frontmatter, flat CSV) |
| FR-IEX-004: scope All / Current Filter / Selected / Collection | `ExportScope` in `export/source.ts` | **Service met, UI partial** - the dialog exposes only All and Collection |
| FR-IEX-005: include thumbnails | `FormatOptions.includeThumbnails` | **Met** (Markdown/HTML honour it; JSON always carries `cover`) |
| FR-IEX-005: include notes | `FormatOptions.includeNotes` | **Met** (Markdown only, as the PRD says) |
| FR-IEX-005: flatten collections | - | **Not implemented** anywhere; no option, no semantics |
| FR-IEX-006: duplicate resolution at import | `import/preview.ts`, `import/commit.ts` | **Met** (out of WS-B scope; must not regress) |
| M9-021: a selection model for Selected export | `ResourceGrid`/`ResourceCard` | **Absent** - there is no multi-select at all |
| M9-023: round-trip regression per scope | `e2e/import-export.spec.ts` | **Partial** - covers All and Collection only |

## 3. Existing behaviour and gaps

### 3.1 Service (`export/source.ts`)

- `selectResources` already implements `all`, `collection`, `selected` and `filter`.
  `selected` reads through `listResources` and keeps only the requested ids, so missing,
  deleted and stale ids are dropped rather than exported; `truncated: true` is set for every
  non-`all` scope.
- `filterByView` mirrors the browse chain (type, source, date, domain, unorganized,
  collection, tags) and is tested against the 500-card grid cap (>500 matches exported).
- **Gap G1 - the filter scope ignores `sort`.** `filterByView` returns rows in
  `listResources` order (createdAt desc) whatever `view.sort` says. Browse orders by the
  active sort, so "Current filter" would not match what the user sees.
- **Gap G2 - the filter scope ignores `q`.** Search lives in `services/search.ts`, not in
  `getLibraryResources`, so a view with an active query exports everything the facets match.
  That is a silent over-export, and Phase E requires the search-query case.
- **Gap G3 - no single read snapshot.** Resources, joins, tags and collections are read in
  separate awaits with no transaction, so a concurrent write can produce a file whose counts
  and memberships disagree. Small in a single-user local app, but it is a stated requirement.
- **Gap G4 - no way to ask a scope how many resources it covers** without building the whole
  file. The dialog needs a count to label and to refuse an empty-result export.

### 3.2 UI (`ExportDialog.tsx`, `SettingsPage.tsx`, `App.tsx`)

- The dialog is mounted inside `SettingsPage` and exposes only Everything / One collection.
- `App` owns the `ViewState` (URL-backed) and the grid; `SettingsPage` receives neither, so
  the dialog has no access to the active filter or to a selection.
- The grid has no selection affordance: `ResourceCard` renders title, thumbnail, trash and
  restore only. Adding a second, dialog-local selection would be a parallel system, which the
  brief forbids - the selection must live with the grid state in `App`.
- Gap G5: because the dialog lives in Settings, a selection made on the grid cannot reach it.
  The dialog must be lifted to a place that sees both the grid and Settings.

### 3.3 Formats

| Format | Collection structure today | Flatten meaning |
| --- | --- | --- |
| JSON | Full tree (`collections[].parent`), every membership in `collectionIds` | Must **not** change: the Raindrop-compatible round-trip contract depends on it |
| Netscape HTML | Nested `<DL>` folders; resource filed under its **first** membership | One level of folders named by full path |
| Markdown | `collections: []` of leaf names in frontmatter | Array of full paths |
| CSV | `collections` column of leaf names, comma-joined | Full paths, comma-joined |

Gaps: names alone collide when two branches both contain "Tools"; there is no path form; and
nothing tells the user that a resource with several memberships is filed once in HTML.

## 4. Required changes

1. `export/source.ts`: apply `view.sort` (shared with the browse service), apply `q` through
   the live search index when the query is non-empty, wrap the snapshot reads in one
   read-only Dexie transaction, and add `countExportScope`.
2. `export/formats.ts`: `flattenCollections` option with full-path folder/column names for
   HTML, Markdown and CSV; JSON untouched; default false (byte-identical to today).
3. `ResourceCard`/`ResourceGrid`: a native checkbox per card (tabbable, labelled), selection
   state owned by `App`, plus a toolbar with the count, "Clear selection" and "Export
   selected…".
4. `ExportDialog`: scope radios Everything / Current filter (N) / Selected (N) / One
   collection; disable a scope that cannot be exported (no active filter, zero selection, no
   collection chosen, zero filter matches) with a visible reason; `flattenCollections`
   checkbox disabled for JSON with a hint.
5. `App` mounts the single `ExportDialog`; `SettingsPage` keeps its Export section but calls a
   prop, so All/Collection exports from Settings are unchanged.

## 5. Format compatibility

- JSON keeps the tree and every membership; flattening is not offered for it (a toggle would
  silently break round-trip).
- HTML flatten writes one folder per full path at the root. Netscape cannot express multiple
  memberships (one folder per bookmark), so a resource in several collections is still filed
  under its first membership; tags still travel in `TAGS`.
- Markdown and CSV are already flat containers, so flattening only upgrades leaf names to
  paths. CSV remains lossy for multiple memberships in the same way it is today (names are
  joined into one cell).
- Identical full paths (two same-named siblings under same-named parents) collapse into one
  folder/label; the remaining membership data is unchanged. Documented limitation.

## 6. Risks

| Risk | Mitigation |
| --- | --- |
| Exporting the whole library when the user expects "filtered" | Filter scope is disabled unless the view has criteria; counts are shown; `truncated` asserted |
| Selection leaking into an unrelated export | One dialog, scope always resets to Everything on close; Selected disabled at zero |
| Flatten changing JSON round-trip | Option only passed to HTML/Markdown/CSV; JSON signature unchanged; default false keeps existing output byte-identical |
| Read transaction causing Dexie "inactive transaction" errors | All awaited reads are Dexie promises; covered by the existing jsdom/fake-indexeddb tests |
| Search query export when the index is unavailable | `countExportScope`/export throw a readable error; the dialog shows it and does not fall back to the library |
| Selection lost when navigating to Settings | Selection state lives in `App`, above the page switch |

## 7. Test strategy

- Unit (`export/formats.test.ts`): flatten for HTML/Markdown/CSV with nested collections,
  duplicate leaf names, unorganized resources, multi-membership, and default-output equality.
- Unit (`export/source` through `json.test.ts`): filter by query + facets, sort order, zero
  matches, trash exclusion, snapshot counts; selected with stale/deleted ids and ordering.
- Component (`ExportDialog.test.tsx`): scope radios and counts, disabled reasons, selected
  export uses the passed ids, flatten toggle disabled for JSON.
- Browser (`e2e/export-scopes.spec.ts`, added to the import/export config): Current filter
  exports only matches, Selected exports only the ticked cards, flatten HTML re-imports into
  flat folders, and a >500-match filter proves the grid cap is not applied.

## 8. Out of scope

WS-C performance/reliability, the M9-007 integration gate, M8 closure decisions, import
conflict policy, and any POC/scratch files.
