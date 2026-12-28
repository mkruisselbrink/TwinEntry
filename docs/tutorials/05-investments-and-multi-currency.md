# 05. Streamlined Investments & Multi-Currency Accounts

TwinEntry eliminates KMyMoney's multi-dialog friction when recording stock/ETF trades and cross-currency transfers while preserving 100% compatible `<SPLIT>` structures in `.kmy` files.

<!-- screenshot
id: t05-investments-portfolio
view: investments
theme: light
annotations:
  - badge: 1
    testid: inv-tab-lots
    label: Open Tax Lots
    placement: left
    offset: [-105, 22]
  - badge: 2
    testid: new-investment-tx-btn
    label: Record trade
    placement: bottom
    offset: [28, 52]
  - badge: 3
    testid: inv-holding-trade-btn
    nth: 1
    label: 1-click Trade
    placement: bottom
    tone: ok
-->

![Investments Portfolio & Holdings Summary](./images/t05-investments-portfolio.png)

---

## 1. Recording Trades, Dividends & Stock Splits

1. Open **Investments** and select your portfolio container (for example, `Vanguard Taxable Portfolio`).
2. Need a new ticker? Click **`+ New Security / ETF`** to register its symbol and name — TwinEntry automatically creates the underlying security sub-account when you record your first trade.
3. Click **`+ Record Investment Activity`** (or **`Trade…`** on a holding) to open the investment transaction modal, choose **`Buy Shares`**, **`Sell Shares`**, **`Cash Dividend`**, **`Reinvest Dividend`**, **`Interest Income`**, **`Return of Capital`**, **`Yield`**, **`Add/Remove Shares`**, or **`Stock Split`**, enter the share count and price (or cash amount), and click **`Record Activity`**.
   - Paired settlement cash transfers to/from your linked Brokerage Cash account and historical share prices in **Prices / FX** are updated automatically.
   - When creating a new **Investment** account in **Accounts**, keep **Create matching Brokerage account** checked to create and link `<Name> (Brokerage)` automatically.
4. Click **`Open Tax Lots`** at the top of **Investments** to inspect per-lot acquired date, shares, unit/total cost basis (`FIFO` or `Average Cost`, factoring in commissions, stock splits, and Return of Capital basis reductions), unrealized gain/loss, and Short-Term (`ST`) vs. Long-Term (`LT`) holding periods. For time-weighted/money-weighted return analysis, open **Reports → Investments → Investment Holdings & IRR** to inspect **Annualized IRR (XIRR) %** alongside starting value, net invested, dividends, and total return.
5. **Automated Security Quotes (`Settings → Quotes`):** In **Prices / FX** or **`Settings` → `Quotes`**, configure a personal **Finnhub API Key** or an optional **`https://` Custom Quote Endpoint** (`{symbol}` or `?symbol=`)—stored strictly in browser `localStorage`—to update security prices in one click.

<!-- screenshot
id: t05-investment-trade
view: investments
theme: light
steps:
  - click: inv-holding-trade-btn
    nth: 0
annotations:
  - badge: 1
    testid: inv-action-select
    label: Buy, Sell, Dividend, Split, RoC
    placement: top
  - badge: 2
    testid: inv-shares-input
    label: Shares, price & fee
    placement: left
  - badge: 3
    testid: inv-submit-btn
    label: Syncs brokerage cash & price
    placement: bottom
    tone: ok
-->

![Investment Transaction Modal with Linked Brokerage Settlement Account](./images/t05-investment-trade.png)

<!-- screenshot
id: t05-open-tax-lots
view: investments
theme: light
steps:
  - click: inv-tab-lots
annotations:
  - badge: 1
    testid: lots-method-fifo
    label: Toggle FIFO vs. Average Cost
    placement: left
  - badge: 2
    target: "[data-testid='investment-lots-panel'] tbody tr"
    nth: 2
    subbox: [0.36, 0.12, 0.11, 0.76]
    label: ST / LT holding period
    placement: bottom
    tone: ok
-->

![Open Tax Lots & Cost Basis Breakdown](./images/t05-open-tax-lots.png)

---

## 2. Multi-Currency Transfers & Foreign Spending

<!-- screenshot
id: t05-fx-converter
view: ledgers
theme: light
region: ledger-entry-bar
padding: 10
steps:
  - click: new-transaction-btn
  - fill: entry-amount-input
    value: "550.00"
  - pickAccount: entry-category-select
    account: A000003
    filter: euro
annotations:
  - badge: 1
    testid: fx-converted-amount-input
    label: Two-way EUR target
    placement: bottom
  - badge: 2
    testid: fx-rate-input
    label: Exact FX rate
    placement: bottom
  - badge: 3
    testid: fx-save-rate-label
    label: Save quote to Price Table
    placement: top
    tone: ok
-->

![Two-Way Multi-Currency Conversion Bar](./images/t05-fx-converter.png)

Whenever you select a category or transfer account denominated in another currency (such as transferring `USD` into a `EUR` travel account):

- TwinEntry reveals the inline **Currency Conversion** panel prefilled with the latest rate from **Prices / FX**.
- Edit either the **Converted Amount** or the **Exchange Rate** — the other field updates instantaneously using exact rational math, and keeping **Save rate to Price Table** checked records the rate for historical net-worth reports.
