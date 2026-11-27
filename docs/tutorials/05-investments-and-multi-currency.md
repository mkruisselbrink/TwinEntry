# 05. Streamlined Investments & Multi-Currency Accounts

TwinEntry eliminates KMyMoney's multi-dialog friction when recording stock/ETF trades and cross-currency transfers while preserving 100% compatible `<SPLIT>` structures in `.kmy` files.

<!-- screenshot
scene: t05-investments-portfolio
theme: light
-->
![Investments Portfolio & Single-Screen Activity Form](./images/t05-investments-portfolio.png)

---

## 1. Recording Trades, Dividends & Stock Splits

1. Open **Investments** and select your portfolio container (for example, `Vanguard Taxable Portfolio`).
2. Need a new ticker? Click **`+ New Security / ETF`** to register its symbol and name — TwinEntry automatically creates the underlying security sub-account when you record your first trade.
3. In **Record Investment Activity**, choose **`Buy Shares`**, **`Sell Shares`**, **`Cash Dividend`**, **`Reinvest Dividend`**, **`Add/Remove Shares`**, or **`Stock Split`**, enter the share count and price, and click **`Record Activity`**.
   - Paired settlement cash transfers to/from your linked Brokerage Cash account and historical share prices in **Prices / FX** are updated automatically.

---

## 2. Multi-Currency Transfers & Foreign Spending

<!-- screenshot
scene: t05-fx-converter
theme: light
region: ledger-entry-bar
padding: 10
-->
![Two-Way Multi-Currency Conversion Bar](./images/t05-fx-converter.png)

Whenever you select a category or transfer account denominated in another currency (such as transferring `USD` into a `EUR` travel account):
- TwinEntry reveals the inline **Currency Conversion** bar prefilled with the latest rate from **Prices / FX**.
- Edit either the **Target Amount** or the **Exchange Rate** — the other field updates instantaneously using exact rational math, and keeping **Save rate to Price Table** checked records the rate for historical net-worth reports.
