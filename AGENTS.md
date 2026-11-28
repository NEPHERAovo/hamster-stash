# AGENTS.md — HamsterStash Engineering Guardrails

> Read `LESSONS.md` before changing code. Read `.agents/skills/paper-design-director/SKILL.md` when editing UI or Paper-skin components.

## 1. Architecture & Boundaries

- **4-Layer Backend**: `UI / Stores -> Domain Services (CoreContext DI) -> Repositories (BaseRepository soft-delete tombstones) -> DataAdapter`. UI components and Zustand stores must never import adapters or repositories directly.
- **Plugin SDK Isolation**: Code in `src/plugins/**` may only import from `src/plugin-sdk` or relative sibling paths inside its own plugin directory.
- **Dual-Skin Separation (`paper` / `modern`)**: Core, domain, stores (except `useThemeStore`), and plugins are skin-agnostic. Leaf UI primitives use CSS tokens under `[data-ui-style="modern"]` in `src/index.css` without `!important` (except `prefers-reduced-motion`) and without inline `isModern ? ... : ...` ternaries.
- **Overlays & Gestures**: Never wrap modals or subpages in native `<dialog>` (clips `.paper-sawtooth-top` and breaks WebKit viewport height). Use `useCloseWatcher` and existing touch gesture hooks.

## 2. Language & UI De-Noising

- **Engineering Layer (100% English)**: `AGENTS.md`, `LESSONS.md`, commit messages, test descriptions, and allowed code comments must be in English. `AGENTS.md` and `LESSONS.md` must contain zero literal CJK characters.
- **Product UI (Concise Chinese)**: User-facing labels, placeholders, buttons, and toasts must be natural, concise Chinese. Exception: top-level `Instrument Serif` page headers (`November 2026`, `Statistics`, `Owned Items`, `Assets`, `Settings`) stay in English.
- **Silent CRUD**: Routine local actions (save, edit, delete, toggle, category/theme switch) provide immediate DOM feedback and must never trigger toasts. Reserve `toast.*` strictly for network tasks, bulk lifecycle actions (clear/import/export), and blocking validation or fatal errors.
- **Zero Instructional Fluff**: Never add explanatory modal subtitles, parenthetical form hints, or secondary descriptions under settings switches.

## 3. Financial Invariants

- **Cents Precision**: Store and calculate all monetary amounts as integer cents (`1 Yuan = 100 Cents`); format to yuan only for display.
- **AA & Reimbursement Offsets**: Records with `offsetTransactionId` are excluded from total income. Net expense equals `Math.max(0, amount - sumOfLinkedOffsets)` across all periods.

## 4. Code Quality

- **TypeScript & Styling**: Strict mode with zero `any`. ESLint zero errors/warnings, no nested ternaries, canonical Tailwind v4 classes, and `cn()` (`clsx` + `tailwind-merge`).
- **Comment Policy**: Comments are banned by default. Only allow non-obvious math/algorithm invariants, browser/platform workarounds, or `/// <reference ... />`. No section banners, variable/interface summaries, or JSX block comments.
- **Zero Compatibility Shims**: In pre-release development, normalize non-conforming data at import/DB boundaries rather than keeping `legacy_` tiers or runtime fallback branches.

## 5. Git & Verification Workflow

- **Sync & Package Manager**: Run `git fetch origin` and align with `origin/main` before starting work. Always use `pnpm` (never `npm`, `npx`, or `yarn`).
- **Atomic Local Commits**: One discrete feature/fix per commit (`<scope>: <imperative English summary>`). Allowed scopes: `ledger`, `stats`, `assets`, `plugin-sdk`, `plugin/items`, `ui`, `test`, `docs`, `ci`, `chore`. Include a `Verified:` body when touching >3 files or >150 lines.
- **Quality Gate & Push Policy**: Every commit must pass `pnpm check` (`pnpm lint && pnpm test && pnpm build`). Never run `git push` without explicit user authorization.
