# 04. Light/Dark Design Tokens, Virtualized Register & Overlays

[`@twinentry/ui`](../../packages/ui/README.md) and [`@twinentry/charts`](../../packages/charts/README.md) implement a desktop-dense, keyboard-first financial interface using Lit 3 Web Components with zero UI or charting third-party dependencies.

---

## 1. Dual Light & Dark Color-Scheme Architecture

1. **Zero-FOUC Initialization (`apps/web/index.html`):** Declares `<meta name="color-scheme" content="light dark">` followed immediately by a synchronous inline script restoring any user-selected `'light'` or `'dark'` override from `localStorage` (`'color-scheme'`).
2. **CSS Cascade Synchronization:** `:root` maps `<meta name="color-scheme">` overrides via `:has(> head > meta[name="color-scheme"][content="dark"])` and `content="light"`, defaulting cleanly to OS `prefers-color-scheme` when unset (`'system'`).
3. **Shadow-DOM Token Boundary (`teTokensCss`):** Components expose public `--te-*` custom properties without seeding them on `:host`, binding private `--_te-*` aliases backed by `light-dark()` so ancestor theme overrides cross every shadow root cleanly without Chromium-only `:host-context()`.
4. **Tabular Numerals & Control Inheritance:** All monetary columns apply `font-variant-numeric: tabular-nums`, and native `<button>`, `<input>`, `<select>`, and `<textarea>` elements inside Shadow DOM declare `font: inherit; color: inherit`.

---

## 2. Virtualized 50k-Row Register (`<te-virtual-ledger>`)

- Uses fixed `31 px` row geometry with top/bottom spacer rows (`overscan = 18`) inside a keyboard-focusable `role="region"` scroll container (`tabindex="0"`) with sticky column headers (`position: sticky; inset-block-start: 0`).
- Supports `ArrowUp` / `ArrowDown` row selection, `Space` / `C` reconcile status cycling (`·` → `C` → `R`), `Enter` / double-click inline editing, and `@container` width adaptation when two `<te-ledger-pane>` instances run side-by-side in **2-Pane Split View**.

---

## 3. Top-Layer Modals (`<te-modal>`) & SVG Drilldown Charts (`<te-financial-chart>`)

- `<te-modal>` promotes native `<dialog>` elements via `.showModal()`, applying `overscroll-behavior: contain` on `dialog:modal` and `dialog::backdrop`, resetting `dialog.returnValue = ''` on close, and pairing `closedby="any"` with a bounding-box `pointerdown`/`pointerup` light-dismiss fallback.
- `<te-financial-chart>` renders crisp vector timelines and grouped bars inside a locked `28 px` single-row header so hover readouts never wrap or trigger layout thrash, emitting `chart-drilldown` events to open matching transactions in a filtered Ledger view.
