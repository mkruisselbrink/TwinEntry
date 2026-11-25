# 04. Light/Dark Design Tokens, Virtualized Register & Overlays

[`@twinentry/ui`](../../packages/ui/README.md) and [`@twinentry/charts`](../../packages/charts/README.md) implement a desktop-dense, keyboard-first financial interface using Lit 3 Web Components with zero UI or charting third-party dependencies.

---

## 1. Dual Light & Dark Color-Scheme Architecture

1. **Zero-FOUC Initialization (`apps/web/index.html` + `apps/web/public/theme-init.js`):** Declares `<meta name="color-scheme" content="light dark">` followed immediately by a synchronous `<script src="/theme-init.js">` (compatible with `script-src 'self'` CSP without `'unsafe-inline'`) restoring any user-selected `'light'` or `'dark'` override from `localStorage` (`'te:color-scheme'`).
2. **CSS Cascade Synchronization:** `:root` maps `<meta name="color-scheme">` overrides via `:has(> head > meta[name="color-scheme"][content="dark"])` and `content="light"`, defaulting cleanly to OS `prefers-color-scheme` when unset (`'system'`).
3. **Shadow-DOM Token Boundary (`teTokensCss`):** Components expose public `--te-*` custom properties without seeding them on `:host`, binding private `--_te-*` aliases backed by `light-dark()` (including WCAG AA `--_te-accent` / `--_te-accent-fg` pairs) so ancestor theme overrides cross every shadow root cleanly without Chromium-only `:host-context()`.
4. **Tabular Numerals & Control Inheritance:** All monetary columns apply `font-variant-numeric: tabular-nums`, and native `<button>`, `<input>`, `<select>`, and `<textarea>` elements inside Shadow DOM declare `font: inherit; color: inherit`.

---

## 2. Virtualized 50k-Row Register (`<te-virtual-ledger>`)

- Uses fixed `31 px` row geometry with top/bottom spacer rows (`overscan = 18`) and `ResizeObserver` viewport tracking inside a keyboard-focusable `role="region"` scroll container (`tabindex="0"`) with sticky `<th scope="col">` column headers (`position: sticky; inset-block-start: 0`).
- Keys row selection on composite `${transactionId}:${splitId}` so same-account transfers remain individually selectable, scrolls keyboard-navigated rows into view (`ArrowUp` / `ArrowDown`), cycles non-frozen reconcile states (`·` → `C` → `R`) via `Space` / `C`, renders locked KMyMoney `'frozen'` (`F`) splits distinctly, and adapts via `@container` width queries in **2-Pane Split View**.

---

## 3. Top-Layer Modals (`<te-modal>`) & Accessible SVG Drilldown Charts (`<te-financial-chart>`)

- `<te-modal>` promotes native `<dialog>` elements via `.showModal()` with unique per-instance `aria-labelledby` IDs, `overscroll-behavior: contain` on `dialog:modal` and `dialog::backdrop`, `dialog.returnValue = ''` reset on close, `closedby="any"` + bounding-box `pointerdown`/`pointerup` light-dismiss fallback, and keyboard shortcut precedence that yields `Escape` to open `<dialog>` elements before view-level handlers.
- `<te-financial-chart>` renders crisp vector timelines and grouped bars inside a locked `28 px` single-row header so hover readouts never wrap or trigger layout thrash, exposing keyboard-focusable hit targets (`tabindex="0"`, `role="button"`, `aria-label`, `Enter`/`Space`) that emit `chart-drilldown` events into a filtered Ledger view.
