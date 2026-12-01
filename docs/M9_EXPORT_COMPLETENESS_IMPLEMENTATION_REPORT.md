# M9 WS-B - Export Completeness Implementation Report

*Date: 2026-12-01 - Scope: the four export scopes (All / Current filter / Selected /
Collection) and the flatten-collections option. The findings are in
`docs/M9_EXPORT_COMPLETENESS_AUDIT.md`; this report records what changed and how it was
verified.*

## 1. Verdict

**WS-B implementation: PASS WITH CONDITIONS.** All four scopes are reachable, Current filter
matches the active query/facets/sort, Selected exports only ticked resources, flatten works for
the formats where it is meaningful, and the regression matrix is green. Conditions are listed
in section 9; none of them is a missing acceptance requirement.

## 2. Requirement traceability

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| FR-IEX-004 scope All | unchanged (`ExportScope {kind:"all"}`) | existing + new tests |
| FR-IEX-004 scope Current Filter | `ExportDialog` radio → `{kind:"filter", view}`; `filterByView` applies `q`, type, source, date, domain, collection, tags, unorganized and `sort` | `json.test.ts`, `ExportDialog.test.tsx`, `export-scopes.spec.ts` |
| FR-IEX-004 scope Selected | grid checkbox → `App` selection state → `{kind:"selected", resourceIds}` | `ExportDialog.test.tsx`, `export-scopes.spec.ts` |
| FR-IEX-004 scope Collection | unchanged | existing tests |
| FR-IEX-005 flatten collections | `FormatOptions.flattenCollections` for HTML/Markdown/CSV; JSON excluded | `formats.test.ts`, `export-scopes.spec.ts` |
| FR-IEX-005 thumbnails/notes | unchanged | existing tests |
| FR-IEX-006 import conflicts | untouched | `ImportDialog` suite |
| M9-023 round-trip per scope | flatten HTML exported, re-imported in a fresh context | `export-scopes.spec.ts` |

## 3. Behaviour of each new scope

### 3.1 Current filter

- Uses the URL `ViewState` the grid is showing, including the committed search query.
- Query matching goes through the search service's uncapped id query
  (`searchAllMatchingIds`), so a filter with 600 matches exports 600, not the 500-card grid
  screen. Order is the active `sort`; `relevance` follows the ranked hit order.
- Soft-deleted rows stay excluded (`listResources`), matching every other scope.
- **Empty / invalid:** the radio is disabled when the view has no criteria (no query, facet,
  collection, tag, date or unorganized flag), with "No search or filters are active." When
  criteria exist but nothing matches, the live count shows `(0)` and the export button is
  disabled with "No resources match the current filter." The whole library is never exported
  as a fallback.
- **Unavailable index:** if the search index is not ready, counting and exporting fail with a
  readable message in the dialog instead of silently widening the scope.
- **Screenshot consistency:** the dialog's count and the file both come from the same filter
  rules; resources, memberships, tags and collections are read in one Dexie `r` transaction.
  The keyword query runs before the transaction opens (a worker round-trip inside a Dexie
  transaction would let it commit early - found and fixed during the browser run).

### 3.2 Selected resources

- The grid's selection is a native checkbox per card, labelled `Select <title>`, tabbable and
  keyboard-operable; it lives in `App`, above the page switch, so it survives opening Settings.
- A toolbar appears while anything is ticked: a polite `role="status"` count ("N resources
  selected"), "Clear selection", and "Export selected…" which opens the dialog with the
  Selected scope preselected.
- The service exports exactly the passed ids, in library order (deterministic), and drops
  deleted, missing and stale ids instead of failing.
- **Zero selection:** the radio is disabled (`Selected resources (0)`) with "Tick resources in
  the library to select them."; the scope cannot fall back to another scope.
- **No leak:** the dialog resets to Everything on close; the browser test opens a fresh dialog
  from Settings after a selected export and asserts Everything is checked and 3 of 3 resources
  are exported. Checkboxes are not rendered in Trash.

### 3.3 Flatten collections

- Default is off. With it off, HTML/Markdown/CSV output is byte-identical to before.
- Labels are the full path joined with `" / "` (e.g. `Dev / Tools`), so two "Tools" folders
  under different parents stay distinguishable.
- HTML: one folder level at the root, one folder per non-empty full path; resources stay in
  their first membership (the format's existing one-folder limitation). Markdown: `collections`
  becomes an array of paths. CSV: the `collections` column carries paths.
- Unorganized resources remain at the HTML root (and blank/derived by the importer's
  synthesized `Unorganized` folder on re-import); nothing is dropped.
- JSON: the toggle is disabled with "JSON keeps the collection tree so a re-import restores
  it."; the tree and every membership are untouched.
- Residual collision: two sibling collections with the same name under same-named parents
  produce the same path and collapse into one folder/label. Membership data is unaffected.

## 4. Format compatibility

| Format | Multi-membership | Structure after flatten | Round-trip |
| --- | --- | --- | --- |
| JSON | every `collectionIds` entry | tree (option not offered) | Raindrop-compatible, unchanged |
| HTML | first membership only (pre-existing) | flat full-path folders | re-import creates flat folders with those names |
| Markdown | every path in `collections` | array of paths | not re-importable by Fluid Deck (unchanged) |
| CSV | names/paths joined in one cell | paths in one cell | CSV import is not a Fluid Deck path (unchanged) |

## 5. Files changed

| File | Change |
| --- | --- |
| `docs/M9_EXPORT_COMPLETENESS_AUDIT.md` | Audit (new) |
| `apps/web/src/services/library.ts` | `sortResources` exported for reuse |
| `apps/web/src/services/search.ts` | `searchAllMatchingIds` (uncapped ranked ids) |
| `apps/web/src/export/source.ts` | query + sort in filter scope, one read transaction, `countExportScope`, `viewHasCriteria` |
| `apps/web/src/export/formats.ts` | `flattenCollections` for HTML/Markdown/CSV |
| `apps/web/src/features/library/ResourceCard.tsx` | selection checkbox |
| `apps/web/src/features/library/ResourceGrid.tsx` | selection props passthrough |
| `apps/web/src/features/import-export/ExportDialog.tsx` | four scopes, counts, guards, flatten toggle |
| `apps/web/src/features/settings/SettingsPage.tsx` | export trigger now a prop |
| `apps/web/src/App.tsx` | selection state, selection bar, single export dialog |
| `apps/web/src/export/json.test.ts` | query/sort/count/selected-id tests |
| `apps/web/src/export/formats.test.ts` | flatten tests |
| `apps/web/src/features/import-export/ExportDialog.test.tsx` | scope/gating tests |
| `e2e/export-scopes.spec.ts` | browser coverage (new) |
| `e2e/import-export.spec.ts`, `e2e/accessibility.spec.ts` | renamed trigger |
| `playwright.import-export.config.ts` | include the new spec |

### Commits (one file per commit)

| Commit | File |
| --- | --- |
| `bf68814` | `docs/M9_EXPORT_COMPLETENESS_AUDIT.md` |
| `99e9b93` | `apps/web/src/services/library.ts` |
| `63e92e0` | `apps/web/src/services/search.ts` |
| `e8bf163` | `apps/web/src/export/source.ts` |
| `29a77f8` | `apps/web/src/export/formats.ts` |
| `b1e30b8` | `apps/web/src/features/library/ResourceCard.tsx` |
| `aee827d` | `apps/web/src/features/library/ResourceGrid.tsx` |
| `0adf338` | `apps/web/src/features/import-export/ExportDialog.tsx` |
| `d7abf09` | `apps/web/src/features/settings/SettingsPage.tsx` |
| `2213273` | `apps/web/src/App.tsx` |
| `ebdcb17` | `apps/web/src/export/json.test.ts` |
| `0604817` | `apps/web/src/export/formats.test.ts` |
| `6ccecd8` | `apps/web/src/features/import-export/ExportDialog.test.tsx` |
| `b2dce15` | `e2e/export-scopes.spec.ts` |
| `7ea05d4` | `e2e/import-export.spec.ts` |
| `fdf996d` | `e2e/accessibility.spec.ts` |
| `6073710` | `playwright.import-export.config.ts` |
| this report | `docs/M9_EXPORT_COMPLETENESS_IMPLEMENTATION_REPORT.md` |

## 6. Test coverage and results

### 6.1 Unit / component

| Suite | Result |
| --- | --- |
| `apps/web/src/export/json.test.ts` | 8 passed (query + sort, counts/empty view, selected ids with a stale id, existing scopes/trash/round-trip) |
| `apps/web/src/export/formats.test.ts` | 9 passed (flatten HTML/MD/CSV, duplicate leaf names, unorganized, byte-identical default) |
| `apps/web/src/features/import-export/ExportDialog.test.tsx` | 7 passed (scope gating, filter count, selected export, flatten availability, existing format/collection tests) |
| Full `pnpm test` | **511 passed / 57 files** |
| `pnpm typecheck` | 5/5 workspaces, 0 errors |
| `pnpm exec eslint .` | exit 0 |
| Prettier (all touched files) | clean |
| `pnpm build` | exit 0; entry 777.06 kB raw / **242.65 kB gzip** (250 kB budget), worker 116.43 kB, formats chunk 5.33 kB / 2.03 kB gzip |

### 6.2 Browser, by project

`e2e/export-scopes.spec.ts` (3 tests per browser): Chromium 3/3, Firefox 3/3, Edge 3/3.

| Suite | Chromium | Firefox | Edge |
| --- | --- | --- | --- |
| Standard acceptance (`playwright.config.ts`, all specs) | 42 passed | 31 passed, 4 skipped | 35 passed |
| Import/export matrix (`playwright.import-export.config.ts`) | 12 passed | 12 passed | 12 passed |
| Export-scope spec alone (all three) | 9 passed total (3 each) | | |

Standard suite total: **108 passed / 4 skipped / 0 failed** (2.4 min). The four skips are the
pre-existing Firefox dialog axe scans (2) and the two Firefox `search-worker` evidence cases -
unchanged by WS-B.

Axe: the export dialog scan still reports zero violations in Chromium and Edge; Firefox keeps
the documented axe crash exception.

## 7. Existing behaviour preserved

- All-resources and collection exports are unchanged: same scope objects, same formats, same
  filenames, same metadata; the formats test asserts the default output is byte-identical when
  flatten is omitted or false.
- Import flows, conflict resolution, checkpoints and progress are untouched (ImportDialog 9/9,
  import/export round-trip 4 tests per browser still green).
- The 500-card grid cap is still a grid concern; the export path never used it and now provably
  ignores it for filters too.
- Search shortcuts, command palette and dialogs are unchanged; the new checkbox and radios are
  labelled and the dialog resets its state on close.

## 8. Known limitations

1. Identical full paths (same-named siblings under same-named parents) collapse into one
   flattened folder/label; resource memberships are not lost, grouping is.
2. Netscape HTML still files a resource in one folder only (first membership), flattened or
   not; tags still travel in `TAGS`.
3. Markdown and CSV remain one-way exports; flattening does not make them importable.
4. Current-filter export requires a ready search index when a query is active; while the index
   builds the dialog reports the error instead of exporting a partial library.
5. Selecting one card and then deleting it elsewhere leaves the id in the selection until the
   next export drops it; the count can temporarily over-report by that stale id.
6. The repository-wide `prettier --check .` reports four pre-existing HTML fixture formatting
   errors; no touched file is affected.

## 9. Conditions

- The selection model is checkbox-only (no shift-range, no select-all-page). That meets the
  keyboard-operable requirement but is deliberately the smallest consistent model.
- Flatten semantics for duplicate full paths and HTML multi-membership are documented
  limitations, not silent data loss of memberships.
- WS-C performance/reliability and the M9-007 gate were not started.

## 10. Verdict

**PASS WITH CONDITIONS** (conditions in section 9).
