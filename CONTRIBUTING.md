# Contributing to Fluid Deck

Thanks for taking a look. Fluid Deck is a local-first bookmark library: no
account, no server, no telemetry. That stance is the product, so the most useful
contributions are the ones that keep it true.

## Prerequisites

- **Node.js 26** (`>=26.0.0 <27` — see `engines` in `package.json` and `.nvmrc`)
- **pnpm 11.13.0** (`packageManager` in `package.json`)

```bash
corepack enable
pnpm install
```

## Local setup

The root has no `dev` script. Start a surface directly:

```bash
pnpm dev:web   # Vite on http://localhost:5199
pnpm dev:ext   # WXT watch mode for the extension
```

The port is strict on purpose: the extension bridge accepts only
`http://localhost:5199` and `http://127.0.0.1:5199`, so a second instance fails
instead of drifting to another port.

To load the extension in Chromium:

```bash
pnpm build:ext
```

Then open `chrome://extensions`, turn on **Developer mode**, choose **Load
unpacked**, and select `apps/extension/.output/chrome-mv3`. Keep the web app open
in a tab and press `Ctrl+Shift+S` (`⌘⇧S` on macOS) on any page.

## Monorepo layout

```
apps/
  web/               React 19 + Vite SPA — the library UI (port 5199)
  extension/         WXT extension — background, popup, capture relay
packages/
  core/              Domain types, Zod schemas, URL canonicalization, view state
  extension-core/    Capture protocol, outbox, metadata, thumbnails, bridge relay
  ui/                Shared UI helpers
e2e/                 Playwright specs — a11y, bridge, capture, import/export, search
docs/                PRD, architecture notes, extension setup guide
```

`packages/core` holds the schemas and URL rules both sides use, so a resource
validated in the extension is valid in the app. Neither shared package touches
`chrome.*` or the DOM.

## Verification commands

Run these from the repository root. CI runs the same set.

| Command          | What it does                                             |
| ---------------- | -------------------------------------------------------- |
| `pnpm typecheck` | Typecheck every workspace package                        |
| `pnpm test`      | Run the Vitest suite once                                |
| `pnpm lint`      | Lint the workspace with ESLint                           |
| `pnpm format`    | Format the workspace with Prettier                       |
| `pnpm build`     | Build every app under `apps/*`                           |
| `pnpm build:ext` | Build Chrome MV3 and Firefox MV3 extension bundles       |
| `pnpm test:e2e`  | Build, then run Playwright on Chromium, Firefox and Edge |

Before opening a pull request, run at least `pnpm typecheck`, `pnpm test` and
`pnpm lint`. If you touched the web app or the extension, run the matching build
too.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(web): add one-click sample library
fix(extension): retry queued captures after a rebuild
docs(readme): document the sample library quick start
refactor(core): share the URL canonicalizer with the extension
test(web): cover idempotent sample seeding
chore(ci): add typecheck, test and lint workflow
```

Keep the subject in the imperative mood, under about 72 characters, and explain
the _why_ in the body when it is not obvious.

## Pull requests

- One focused change per pull request. Small diffs get reviewed faster.
- Fill in the pull request template, including the verification checklist.
- Add a test for new behaviour. If something genuinely cannot be tested, say why
  in the pull request.
- Do not include unrelated formatting or refactors.

## Code Comments

Keep comments short, natural and focused on the _why_ for non-obvious quirks.
Do not add line-by-line narration, ASCII banners or redundant JSDoc.

## Accessibility and motion

Fluid Deck is keyboard-first and accessible by design. If you add UI:

- Use the existing primitives in `apps/web/src/components/ui` (`Button`, `Blur`,
  `Toast`, `AnimatedSelect`) and the OKLCH Verdigris tokens. Do not introduce raw
  unstyled buttons or hard-coded colours.
- Keep `prefers-reduced-motion` parity: with reduced motion set, motion stops —
  no fades, slides or scale.
- Preserve existing ARIA labels, empty-state headings and test ids; the
  Playwright accessibility and inbox specs depend on them.

## Reporting bugs and requesting features

Use the issue templates in `.github/ISSUE_TEMPLATE/`. For bugs, include the
browser, OS and steps to reproduce. Never paste private bookmark data — a
redacted export or a minimal hand-written example is enough.

## License

By contributing, you agree that your contributions are licensed under the MIT
License (see `LICENSE`).
