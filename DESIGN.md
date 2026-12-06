# DESIGN.md — HamsterStash UI Design System

> Covers both visual skins: **Paper mode (`uiStyle === 'paper'`)** and **Modern Liquid Glass mode (`uiStyle === 'modern'`)**. Keep `paper` mode 100% zero-overhead when editing `modern` glass primitives, and never introduce inline `isModern ? ... : ...` ternaries in leaf UI components when `[data-ui-style="modern"]` CSS tokens in `src/index.css` suffice.

---

## Part A — Paper Mode (`uiStyle === 'paper'`)

### 1. Visual Architecture

- **Receipt-Grouped Ledger**: Group same-day transactions inside a single receipt sheet (`bg-(--paper-sheet)`, `rounded-[2px]`) with `1px dashed` row dividers. Pair a `26x26px` square category badge with a single-line `DotSeparated` subtitle (`time · category · account`) and a right-aligned tabular amount; omit per-row running balances.
- **Note-Pad Transaction Drawer**: Use top-centered `.washi-tape`, a `.paper-sawtooth-top` upper edge (`overflow: visible` on outer wrappers), a 4-column unscrollable category grid (`1px dotted border-(--rule-hairline)`), and a 4x4 calculator keypad at the bottom.
- **Physical Craft & Functional Signals**: Cut core summary stubs with `.paper-deckle-bottom`; show `.brass-clip` in the top-right only when a voucher is attached; render transaction states via `.real-stamp` / `.paper-stamp`. Keep floating action buttons level without tilt.
- **Dual-Axis Typography & Theme Tokens**: Use `Geist Mono` (`font-mono tabular-nums`) for amounts and reconciliation, and `Instrument Serif` (`font-serif-display`) for top-level English page headers (`November 2026`, `Statistics`, `Owned Items`, `Assets`, `Settings`). Never hardcode `#ffffff`, `#1E1D1A`, or `bg-white`; always use `--paper-sheet`, `--paper-sunken`, and `--rule-hairline` across all 10 light/dark paper themes.
- **Overlays & Navigation Gestures**: Never use native `<dialog>`. Intercept Android back and `Escape` with `useCloseWatcher`, and preserve iOS `edgeThreshold: 36px` edge-swipe in `SubPageShell`.

### 2. Anti-AI-Slop Guardrails (Global)

- **No Generic Pastel Circles or Grid Chrome**: Never use round pastel icon backdrops or vertical table borders.
- **No Instructional Fluff or Noisy Toasts**: Never add explanatory modal subtitles, parenthetical hints, or switch descriptions; keep routine local CRUD silent (reserve `toast.*` for network tasks, bulk import/export, and validation or fatal errors).
- **No Nested Rounded Cards (Paper)**: Keep Paper radii strictly between `2px` (`rounded-xs`) and `4px` (`rounded-sm`), max `6px` — never stack multi-layer white rounded cards.
- **No Boxed Form Inputs (Paper)**: Keep transaction amounts borderless and use a single `1px dashed` bottom rule for notes.

### 3. Paper Style Quick Reference

| Surface / Trait | Class / Pattern |
|---|---|
| Corner radii | `rounded-xs` (2px), `rounded-sm` (4px), max `6px` |
| Cotton paper texture | `.paper-pulp-grain` |
| Torn / sawtooth edges | `.paper-deckle-bottom`, `.paper-sawtooth-top` |
| Tape & lifted corner | `.washi-tape`, `.corner-lift-shadow` |
| Numerals & display headers | `font-mono tabular-nums`, `font-serif-display` |
| Stamps & voucher clip | `.real-stamp` / `.paper-stamp`, `.brass-clip` |
| Tactile press feedback | `active:scale-[0.985] transition-transform` |

---

## Part B — Modern Liquid Glass Mode (`uiStyle === 'modern'`)

> Benchmarked against native **iOS 26 Liquid Glass** and `uikit.even.how`, engineered primarily for **iOS Safari** (WebKit) using localized `<canvas>` WebGL + strip DOM backdrop proxies where optical refraction is required, and CSS glass / 3D-perspective primitives elsewhere.

### 4. Optical & Material Principles

- **3-Level Continuous LOD Blur Pyramid**: Never fake glass defocus with a flat `mix(blur, sharp)` over a single blur texture. Generate a multi-stage separable Gaussian pyramid (`uBackdropTex` sharp, `uMidBlurTex` ~3.5px sigma, `uWideBlurTex` ~11px sigma) and interpolate continuously with inward SDF distance so the outer curved bevel remains crystal-sharp while the body deepens smoothly into frosted diffusion.
- **Smoky Resting Veil to Luminous Active Glass (`blur_fill`)**: Never tint resting light-mode glass with pure `#FFFFFF` (which eliminates contrast against light pages and produces a flat opaque-paint look). Combine `blur_fill` (`darken` + `lighten` compositing against wide-blurred backdrop) with a cool translucent smoky-gray veil at rest (`rgb(0.905, 0.912, 0.928)`), easing smoothly via `uDockGlow` into luminous frosted white (`rgb(0.996, 0.998, 1.0)`) on press/drag. In dark mode, lift from deep obsidian (`rgb(0.085, 0.090, 0.118)`) to cool luminous glass (`rgb(0.195, 0.210, 0.255)`).
- **Two-Layer Quarter-Circle Refraction (`glassProfile`)**:
  - Use the quarter-circle bevel profile `profile(depth, amount, H) = amount * (1 - sqrt((2 - s) * s))` (`s = clamp(depth / H, 0, 1)`), yielding `0` distortion across the crystal interior and a smooth steep meniscus at the outer rim.
  - **Background / Container Layer**: Sample **outward** (`+grad * profile`) so lifted/protruding lens caps transparently reveal the outer page backdrop and refract container edges cleanly inward.
  - **Foreground Glyph / Control Layer**: Keep the interior **inward-anchored** (no artificial outward radial center push that shoves icons onto edges) and apply **inward** bevel bending (`-grad * profile`) so strokes near the curved wall flare organically along the dome normal.
  - **Silky Box-Filtered Spectral Dispersion**: Confine chromatic aberration strictly to the steep curved meniscus wall (`height <= 10.5px`, `amount <= 4.2px`) using a 7-tap continuous linear R-G-B spectral ramp with per-tap tangential box smoothing and per-channel compositing (`bg * (1 - a_c) + c`) — zero disjoint neon pink/cyan stripes or gray alpha halos.
- **Razor-Sharp Angular Specular Highlights & Retina Sub-Pixel Hairlines**:
  - **Never** draw uniform 360-degree white edge bands or CSS-pixel dark strokes.
  - Compute physical pixel size `px = 1.0 / max(1.0, uDpr)` and anti-aliasing width `aa = 0.65 * px`.
  - Apply subtle rim meniscus wall shading (`wallShade`) for optical thickness, then layer narrow directional **Key/Fill diagonal specular arcs** (`keyDir ~ normalize(-0.74, -0.67)`, `height ~ 2.8–3.0 * px`) using color-bias compositing `(b * (-2 * rgb + 3) + 1) * rgb`.
  - Draw container and lens hairlines at `1.35 * px` to `1.45 * px` (true 1-physical-pixel Retina delicacy on 3x iPhone screens) with whisper-soft downward-only elevation shadows.
- **Exact Premultiplied Porter-Duff Compositing**: Always composite shadows, glass platters, and lifted lenses using premultiplied `source-over` (`overPremul(src, dst) = src + dst * (1 - src.a)`). Never `mix(shadowColor, glassColor, glassAlpha)`, which blackens every anti-aliased border pixel into a dark 360-degree ring on Retina displays.

### 5. Motion & Viscoelastic Physics Choreography

Decouple interactive springs so each physical cue reads distinctly at 60–120Hz:

| Channel | Spring Parameters | Purpose |
|---|---|---|
| Finger Drag Tracking | `response: 0.085s, ζ: 0.86` | Immediate tactile coupling while dragging |
| Tap-Switch Glide | `response: 0.56s, ζ: 0.68` | Unhurried visible glide with subtle target overshoot |
| Container Breathing (`dockExpand`) | `response: 0.28s, ζ: 0.60` | Lively whole-bar outward swell (`+5.5px` W / `+2.4px` H) + synced glyph spread |
| Material Excitation (`dockGlow`) | `response: 0.42s, ζ: 0.94` | Gentle smoky-gray to luminous-white illumination |
| Viscoelastic Morph (`deform`) | `response: 0.25s, ζ: 0.42` | Volume-conserving horizontal stretch / vertical narrowing during glide, followed by crisp braking compression and jelly rebound |
| Hydrodynamic Taper (`flowSkew`) | `response: 0.28s, ζ: 0.60` | Asymmetric SDF teardrop warp (full leading nose, tapered trailing tail, surface-tension waist pinch) |

### 6. Platform, Performance & Architecture Guardrails

- **iOS Safari Backdrop Strategy**: WebKit does not support `backdrop-filter: url(#svg-filter)` (WebKit Bug 245510). Real-time DOM refraction uses `backdropProxy.ts` (strip 2D canvas walker with `Range` text bounds, `ctx.clip()` rounded rects, `<img>`, and SVG `Path2D`) uploaded to WebGL without `ctx.getImageData()` readback stalls; luminance is sampled on the GPU from `uWideBlurTex`.
- **WebGL Context Budget (Shared Host Rule)**: iOS Safari caps concurrent WebGL contexts at ~8–16 per page. Never spawn separate WebGL contexts per small control; Phase 2 WebGL controls (`SegToggle`, `PaperSwitch`, `FloatingActionButton`, `Search`) must share a single pooled offscreen WebGL host or use lightweight GPU-composited CSS/SVG glass where refraction is unnecessary.
- **Zero-Idle Wake & 120Hz ProMotion**: Sleep the `rAF` loop completely at `0fps` when idle; wake on pointer events, scroll (+240ms coast), `MutationObserver`, and `ResizeObserver`. Toggle `.liquid-glass-refresh-booster` only while animating to unlock 120Hz ProMotion frame pacing on iOS Safari.
- **Native Touch Hygiene & Fallback**: Block accidental iOS text magnifier loupes on interactive glass surfaces via non-passive `touchstart` `preventDefault()` + `-webkit-touch-callout: none` (preserving `user-select: text` on inputs/textareas). Every WebGL component must degrade cleanly to an interactive CSS frosted glass fallback on `webglcontextlost` or WebGL unavailability.
- **Visual Verification Standard**: Always verify glass shader changes using **2x zoomed tight crops** of both resting and active states (never full-viewport thumbnails alone).

### 7. Component Tiering Matrix (Modern Mode)

| Tier | Rendering Strategy | Target Components |
|---|---|---|
| **Tier 1 — Interactive Liquid Lens** | Shared WebGL glass lens + viscoelastic spring morph | `LiquidGlassDock` (done), `SegToggle`, `PaperSwitch`, `FloatingActionButton` |
| **Tier 2 — Translucent Floating Glass** | Multi-layer CSS `backdrop-filter` + Key/Fill specular border + spring press/morph | Search pill (`TransactionGroup`, `PaperIconPickerModal`), `PageHeader` glass pills, `PaperSelect` popover menu, `ConfirmDialog` glass alert, `Toast` dynamic pill, `PaperModal` sheet |
| **Tier 3 — 3D Tactile Controls** | Continuous scroll-linked 3D cylinder transform + central frosted glass selection lens | `TimeWheelPanel` (`UIPickerView` cylindrical perspective wheel) |
