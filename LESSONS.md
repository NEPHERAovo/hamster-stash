# LESSONS.md — Active Engineering Lessons

> Verified lessons from regressions. Rules promoted to `AGENTS.md` are pruned from here to keep context lean.

- **Sawtooth Drawer Overflow**: Keep `overflow: visible` on outer wrappers of `.paper-sawtooth-top` drawers; `overflow: hidden` clips the `-6px` sawtooth edge.
- **iOS WebKit Viewport Chain**: Never use `-webkit-fill-available` on `#root`; use `100%` / `100dvh`, anchor app shell with `fixed inset-0`, and avoid `position: relative` + `z-index` + `overflow: hidden` on ancestors of fixed elements.
- **Decoupled Backdrop Blur**: Animate modal backdrop opacity on its own element (`cubic-bezier(0.16, 1, 0.3, 1)`, `will-change: opacity`) rather than wrapping the sliding sheet, so WebKit does not delay GPU blur rasterization.
- **Tailwind v4 ESLint Config**: Keep `settings.tailwindcss.cssConfigPath: 'src/index.css'` and disable `no-custom-classname` / `enforces-canonical-classname` in `eslint.config.js` so dynamic CSS var tokens (`bg-(--paper-sheet)`, `rounded-(--radius-md)`) pass linting.
- **Sharded WebDAV Manifests**: Partition WebDAV sync via content-hashed `manifest.json` shards (`settings.json`, `meta.json`, `transactions/YYYY.json`) instead of monolithic full-book blobs.
