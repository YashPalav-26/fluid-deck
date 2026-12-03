# Repository Cleanup Report

*Date: 2026-12-03 | Scope: repository hygiene only — no features, no refactors, no dependency or version changes, no behaviour changes.*

## 1. What was removed

23 superseded documents and 8 scratch output files. Nothing under `apps/`, `packages/`, `e2e/`, `docs/architecture/`, `docs/validation/`, `poc/`, or any configuration file was touched.

### 1.1 Completed-phase planning and milestone process documents (17)

These describe *how* already-shipped work was planned and reviewed. Their durable output lives in `docs/architecture/` (ADRs and the eight architecture documents), `docs/PRODUCT_REQUIREMENTS_DOCUMENT.md`, and the current code and tests.

| File | Why it is obsolete |
| --- | --- |
| `PHASE_1_FINAL_REVIEW.md` | Phase 1 exit gate; product requirements now live in the PRD |
| `PHASE_2_FINAL_ARCHITECTURE_REVIEW.md` | Phase 2.9 review; decisions distilled into ADR-001…ADR-020 |
| `PHASE_3_IMPLEMENTATION_PLAN.md` | Superseded by the sprint plans that were actually executed |
| `PHASE_3_TASK_BREAKDOWN.md` | M0–M8 task list, all complete and recorded in `PROJECT_PROGRESS.md` |
| `PHASE_4_ENTRY_REVIEW.md` | Phase 4 entry gate; work has since shipped |
| `PHASE_4_EXECUTION_ROADMAP.md` | Roadmap diverged from the executed sprint plan |
| `SPRINT_1_IMPLEMENTATION_REPORT.md` | Completed sprint report; superseded by code, tests and architecture docs |
| `SPRINT_2_CLOSURE_REVIEW.md` | Completed sprint review |
| `SPRINT_2_IMPLEMENTATION_REPORT.md` | Completed sprint report |
| `SPRINT_3_ACCEPTANCE_REVIEW.md` | Completed sprint review |
| `SPRINT_3_IMPLEMENTATION_REPORT.md` | Completed sprint report |
| `SPRINT_4_ACCEPTANCE_REVIEW.md` | Completed sprint review |
| `SPRINT_4_IMPLEMENTATION_PLAN.md` | Plan for shipped work |
| `SPRINT_4_IMPLEMENTATION_REPORT.md` | Completed sprint report |
| `SPRINT_5_IMPLEMENTATION_PLAN.md` | Plan for shipped work (M6) |
| `SPRINT_5_IMPLEMENTATION_REPORT.md` | Completed sprint report (M6) |
| `SPRINT_5_READINESS_REVIEW.md` | Readiness gate for a sprint that has since closed |

### 1.2 Stale one-off operational artifacts (6)

| File | Why it is obsolete |
| --- | --- |
| `GIT_CHECKPOINT_REPORT.md` | One-off report on commit `7899782`; the history is the record |
| `ENVIRONMENT_AUDIT.md` | States "Git status: Not a git repository" — captured before the repo existed |
| `MCP_INVENTORY.md` | Tool inventory from 2026-11-07; lists servers since removed or replaced |
| `SKILL_SELECTION_MATRIX.md` | Agent skill evaluation from 2026-11-07 |
| `COST_AND_TOKEN_OPTIMIZATION.md` | Agent operating protocol pointing at `docs/ADR/` (does not exist) and Phase 9 |
| `PRD_CONSISTENCY_AUDIT.md` | One-off correction pass whose fixes are already applied in the PRD |

### 1.3 Scratch output files (8, untracked)

`build_output.txt`, `git_diff.txt`, `git_status.txt`, `lint_output.txt`, `summary.txt`, `test_output.txt`, `test_run.txt`, `typecheck_output.txt` — captured command stdout, no unique content.

## 2. Deliberately retained

**Essential (A)** — `apps/web` (104 files), `apps/extension` (10, including `wxt.config.ts`), `packages/core|ui|extension-core` (43), all 15 `e2e/` specs plus 7 fixtures, `playwright.config.ts`, `playwright.import-export.config.ts`, `playwright.preview.config.ts`, `playwright.benchmark.config.ts`, `vitest.config.ts`, `eslint.config.js`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.nvmrc`, `.prettierrc.json`, `.prettierignore`, `.gitignore`.

**Useful (B)** — the product set (`PRODUCT_REQUIREMENTS_DOCUMENT.md`, `PRODUCT_VISION.md`, `TARGET_USERS_AND_PERSONAS.md`, `USER_JOURNEYS_AND_WORKFLOWS.md`, `INFORMATION_ARCHITECTURE.md`, `MVP_FEATURE_PRIORITIZATION.md`, `COMPETITIVE_RESEARCH.md`, `TECHNICAL_DIRECTION_EVALUATION.md`), all 10 `docs/architecture/` documents including the 20 ADRs, `DEVELOPMENT_WORKFLOW.md`, `PROJECT_PROGRESS.md`, the 3 `docs/validation/` POC records, `PHASE_3_DECISION_REGISTER.md` (binding user/tech decisions), and the Sprint 6 and Sprint 7 sets — including `SPRINT_6_WORKER_DECISION.md`, which the ADRs cite because ADR-008 ("no workers") was superseded by it.

**Sprint 6/7 kept on purpose:** they are the current era. `M9_*` documents, `SPRINT_7_CLOSURE_REVIEW.md` and the per-task import reports describe decisions the in-progress M9 work builds on. `SPRINT_4_TECHNOLOGY_EVALUATION.md` was kept as well: it is the only record of *why* cmdk, Radix Dialog, dnd-kit and lucide were chosen, and the ADRs do not cover library selection.

**Benchmark data kept:** `SPRINT_6_BENCHMARK_RESULTS.json` and `SPRINT_6_BENCHMARK_WORKER_RESULTS.json` are read by `playwright.benchmark.config.ts` and two benchmark specs — removing them would break the benchmark suite.

## 3. Uncertain — left untouched

| Item | Reason |
| --- | --- |
| `poc/extension-bridge/` (15 files, untracked) | Referenced by `docs/validation/EXTENSION_BRIDGE_POC_*.md`; a POC with its own `package-lock.json` and screenshots. Not provably abandoned, so retained |
| 13 modified files under `apps/web/`, `docs/PROJECT_PROGRESS.md`, the two benchmark JSONs, `playwright.benchmark.config.ts` | Pre-existing uncommitted work from a separate in-flight workstream. Untouched and uncommitted |
| `docs/M9_IMPORT_BENCHMARK_RESULTS.json`, `e2e/import-benchmark.spec.ts` (untracked) | New benchmark work in progress |
| `bench-worker.log`, `import_bench_baseline.log` | Gitignored local benchmark logs for that same in-flight work |
| `test-results/` | Gitignored, regenerated by every Playwright run |

## 4. Statistics

| Metric | Before | After |
| --- | --- | --- |
| Tracked files | 273 | 251 (includes this report) |
| Tracked documentation files (`docs/`) | 81 | 59 (includes this report) |
| Untracked scratch output files at root | 8 | 0 |
| Working-copy size, source + docs (excl. `node_modules`, `dist`, `.output`, `test-results`) | ~2.84 MB | 2.56 MB |

Bytes removed: 248,290 (23 documents) + 36,765 (8 scratch files) ≈ 285 KB.

The repository has no `README.md` or `LICENSE` file; that was already true before this cleanup and adding one was out of scope.

## 5. Verification

Run after the deletions, with nothing else executing.

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `pnpm typecheck` | PASS — exit 0, all workspaces |
| Unit suite | `pnpm test` | PASS — 57 files / 520 tests |
| Production build | `pnpm build` | PASS — exit 0; web entry 789.02 kB raw / 246.54 kB gzip, search worker 116.43 kB lazy chunk; extension builds for chrome-mv3, firefox-mv3, firefox-mv2 |
| Entry points | build output inspection | PASS — `apps/web/dist/index.html`, `chrome-mv3/manifest.json`, `firefox-mv3/manifest.json` present (Edge runs the chromium build) |
| Acceptance suite | `pnpm exec playwright test --project=chromium --project=firefox --project=edge` | PASS — 111 passed / 4 skipped / 0 failed (Chromium 43, Firefox 32 + 4, Edge 36) |
| Import/export matrix | `pnpm exec playwright test --config=playwright.import-export.config.ts` | PASS — 36 passed |
| Lint | `pnpm exec eslint .` | **FAIL — pre-existing, not cleanup-owned.** One error: `queueOrApplyWorkerMutation` unused at `apps/web/src/services/search.ts:825`. That file has an uncommitted 779-line modification from another workstream; in `HEAD` the function is called, in the working copy the calls are gone. The identical error was present before any cleanup action |
| Format | `pnpm exec prettier --check .` | **FAIL — pre-existing.** Unformatted tracked files (`repositories/tags.ts`) and four browser bookmark fixtures that Prettier's HTML parser cannot parse (`e2e/fixtures/import/html/*.html`, intentionally containing browser-style implicit closing tags). Unchanged by cleanup: `docs/` and `poc/` are in `.prettierignore`, and `.txt` is not a Prettier target |

**Honest verdict:** the cleanup itself is clean — every check that the deleted files could affect passes. The two red gates were red before the cleanup and live in code owned by an active, uncommitted workstream. They are reported here rather than fixed, because editing those files would have overwritten unrelated work. The 4 Firefox skips are the known ones (two dialog axe scans that crash axe-core with an open Radix dialog, two `search-worker` cases with their own skip).

## 6. Remaining cleanup opportunities

1. **`docs/SPRINT_6_*` (13 files) and `docs/SPRINT_7_*` (12 files)** are the next tranche. They were kept because M9 still cites them; once M9 closes they can be reduced to `SPRINT_6_WORKER_DECISION.md` and `SPRINT_7_CLOSURE_REVIEW.md`.
2. **`docs/COMPETITIVE_RESEARCH.md` (27 KB), `MVP_FEATURE_PRIORITIZATION.md` (35 KB), `TECHNICAL_DIRECTION_EVALUATION.md` (36 KB)** overlap with the PRD. They were kept because they carry the reasoning behind scope decisions.
3. **`poc/extension-bridge/`** should be resolved explicitly: either fold the findings into `docs/validation/` and delete it, or track it as a real example.
4. **No `README.md`.** A short one (what it is, `pnpm install`, `pnpm dev:web`, `pnpm test`, `pnpm test:e2e`) would do more for navigability than any further doc deletion.
5. **Dangling links.** Kept documents still link to the 23 deleted files by name (mostly `PROJECT_PROGRESS.md`, `SPRINT_6_REPOSITORY_RECONCILIATION.md` and the Sprint 6/7 reports). `PROJECT_PROGRESS.md` was left unedited because it holds uncommitted user changes; the links are historical narrative, not build or test inputs.
