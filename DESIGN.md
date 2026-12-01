# DESIGN.md — HamsterStash Paper UI Guidelines

> Applies to **Paper mode (`uiStyle === 'paper'`)**. Modern liquid-glass mode is driven purely by `[data-ui-style="modern"]` CSS tokens in `src/index.css`.

## 1. Visual Architecture

- **Receipt-Grouped Ledger**: Group same-day transactions inside a single receipt sheet (`bg-(--paper-sheet)`, `rounded-[2px]`) with `1px dashed` row dividers. Pair a `26x26px` square category badge with a single-line `DotSeparated` subtitle (`time · category · account`) and a right-aligned tabular amount; omit per-row running balances.
- **Note-Pad Transaction Drawer**: Use top-centered `.washi-tape`, a `.paper-sawtooth-top` upper edge (`overflow: visible` on outer wrappers), a 4-column unscrollable category grid (`1px dotted border-(--rule-hairline)`), and a 4x4 calculator keypad at the bottom.
- **Physical Craft & Functional Signals**: Cut core summary stubs with `.paper-deckle-bottom`; show `.brass-clip` in the top-right only when a voucher is attached; render transaction states via `.real-stamp` / `.paper-stamp`. Keep floating action buttons level without tilt.
- **Dual-Axis Typography & Theme Tokens**: Use `Geist Mono` (`font-mono tabular-nums`) for amounts and reconciliation, and `Instrument Serif` (`font-serif-display`) for top-level English page headers (`November 2026`, `Statistics`, `Owned Items`, `Assets`, `Settings`). Never hardcode `#ffffff`, `#1E1D1A`, or `bg-white`; always use `--paper-sheet`, `--paper-sunken`, and `--rule-hairline` across all 10 light/dark paper themes.
- **Overlays & Navigation Gestures**: Never use native `<dialog>`. Intercept Android back and `Escape` with `useCloseWatcher`, and preserve iOS `edgeThreshold: 36px` edge-swipe in `SubPageShell`.

## 2. Anti-AI-Slop Guardrails

- **No Generic Pastel Circles or Grid Chrome**: Never use round pastel icon backdrops or vertical table borders.
- **No Instructional Fluff or Noisy Toasts**: Never add explanatory modal subtitles, parenthetical hints, or switch descriptions; keep routine local CRUD silent (reserve `toast.*` for network tasks, bulk import/export, and validation or fatal errors).
- **No Nested Rounded Cards**: Keep radii strictly between `2px` (`rounded-xs`) and `4px` (`rounded-sm`), max `6px` — never stack multi-layer white rounded cards.
- **No Boxed Form Inputs**: Keep transaction amounts borderless and use a single `1px dashed` bottom rule for notes.

## 3. Paper Style Quick Reference

| Surface / Trait | Class / Pattern |
|---|---|
| Corner radii | `rounded-xs` (2px), `rounded-sm` (4px), max `6px` |
| Cotton paper texture | `.paper-pulp-grain` |
| Torn / sawtooth edges | `.paper-deckle-bottom`, `.paper-sawtooth-top` |
| Tape & lifted corner | `.washi-tape`, `.corner-lift-shadow` |
| Numerals & display headers | `font-mono tabular-nums`, `font-serif-display` |
| Stamps & voucher clip | `.real-stamp` / `.paper-stamp`, `.brass-clip` |
| Tactile press feedback | `active:scale-[0.985] transition-transform` |
