# 01. Coexisting Safely with Desktop KMyMoney

TwinEntry is built so you do not have to make an all-or-nothing jump away from desktop KMyMoney. You can open an existing `.kmy` file in TwinEntry, enter or reconcile transactions, save back to `.kmy`, and reopen the same file in KMyMoney without losing budgets, custom reports, online-banking metadata, or precision.

---

## 1. Pre-Flight Verification (Optional Local Check)

Before editing your primary financial file for the first time, you can run TwinEntry's offline verifier locally from a terminal. Your file never leaves your machine:

```bash
npm run verify:kmy -- ~/Documents/Finances/my-books.kmy
```

The verifier decompresses the `.kmy` archive, validates every double-entry transaction split, re-serializes the XML tree, and confirms **zero structural diffs** against the original file.

> [!TIP]
> In desktop KMyMoney, you can also select **File → Save As…** and choose **Anonymous files (`*.anon.xml`)** to create a scrubbed copy with randomized balances and anonymized names if you ever want to test workflows or report an issue safely.

---

## 2. Start / Recent Ledgers Picker, Multi-Tab Sessions & Saving `.kmy` Files

On first launch (with no active book), TwinEntry presents the **Start / Recent Ledgers Picker** with four starting options:

- **Open `.kmy` / `.xml` File…** — Open your existing KMyMoney book directly from disk.
- **Open from Google Drive…** — Connect via Google OAuth (`drive.file` scope) and open a `.kmy` / `.xml` file stored in your Google Drive.
- **Create Blank Book** — Start a fresh double-entry book with standard KMyMoney root accounts.
- **Explore Demo Book** — Load the built-in Household Demo Ledger to explore workflows safely (you can also open `?demo=1` directly).

Once you have two or more local ledgers—or whenever you click the **Active Book Pill** in the top bar (or press `Jump ⌘K` → **Switch Ledger / Recent Ledgers…**)—the picker lists your recent ledgers with a **Reopen Last Ledger** shortcut, account/transaction counts, source badges (**`Google Drive`**, **`Disk file`**, or **`Browser draft`**), durability badges, **New Tab** links (`?doc=<uuid>`), and live **`Open in another tab`** presence badges.

<!-- screenshot
id: welcome-screen
book: welcome
theme: light
annotations:
  - badge: 1
    testid: welcome-open-kmy-btn
    label: Open local .kmy or .xml book
    placement: left
  - badge: 2
    testid: welcome-new-book-btn
    label: Create blank double-entry book
    placement: left
  - badge: 3
    testid: welcome-load-demo-btn
    label: Explore Household Demo Ledger
    placement: right
-->

![TwinEntry Welcome Screen](./images/t01-welcome-screen.png)

<!-- screenshot
id: t01-start-picker-recents
book: welcome
theme: light
setup: start-picker-recents
annotations:
  - badge: 1
    testid: welcome-reopen-last-btn
    label: One-click shortcut to resume most recent ledger
    placement: left
  - badge: 2
    testid: open-in-other-tab-badge
    label: Live cross-tab presence indicator
    placement: left
  - badge: 3
    testid: recent-new-tab-link
    label: Open a second ledger side-by-side in a new tab
    placement: bottom
-->

![Start Picker with Recent Ledgers and Multi-Tab Presence](./images/t01-start-picker-recents.png)

TwinEntry supports three file workflows depending on your browser and where you store your `.kmy` book:

| Workflow / Browser                 | File Workflow                                       | How Saving Works                                                                                                                                                                                                                           |
| :--------------------------------- | :-------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Google Drive (All Browsers)**    | **`Drive…`** / **Open from Google Drive…**          | Authenticates via Google OAuth (`drive.file`) and tracks the Drive `headRevisionId`. Shows **`Synced`** (green) when clean and **`Unsaved`** (amber) while local edits are queued; pressing `Cmd+S` (`Ctrl+S`) saves back to Google Drive. |
| **Chrome, Edge, Brave (Chromium)** | **Open Local `.kmy` File** (`FileSystemFileHandle`) | Pressing `Cmd+S` (`Ctrl+S`) writes directly back to your `.kmy` file on disk (**`Saved to disk`** badge) — and warns you first if desktop KMyMoney modified the file while TwinEntry was open.                                             |
| **Safari, Firefox**                | **Import `.kmy` / Export `.kmy`**                   | TwinEntry requests persistent browser storage (`navigator.storage.persist()`), autosaves to `IndexedDB`, and shows **`Local only`** or **`Unexported`** until you click **`Export .kmy`** (**`Exported`** badge).                          |

> [!NOTE]
> To set up Google Drive sync (including one-time Google Cloud OAuth 2.0 Web Client ID configuration in **`Settings → Cloud / Google Drive`** or via `VITE_GOOGLE_CLIENT_ID`), follow **[08. Syncing Ledgers with Google Drive](08-google-drive-sync.md)**. On Google Drive-backed ledgers, finishing a statement reconciliation also saves an immutable snapshot to `backups/YYYY-MM-DD-reconciled.kmy` automatically (local/manual ledgers display a 1-click **Download Milestone Backup** prompt in the top bar instead).

---

## 3. In-App Book Consistency Check (`Check`)

At any time—for example, right after importing an older `.kmy` archive—click **`Check`** in the top bar (or open **`Jump ⌘K`** → **`Check Book Consistency…`**) to run TwinEntry's built-in consistency audit:

- Verifies every transaction balances to zero in exact `Rational` math.
- Flags splits, payees, accounts, budgets, or saved reports referencing deleted entities (with 1-click undoable **`Repair`** / **`Repair All`** for stale metadata links).
- Detects foreign-currency and security splits missing historical price quotes (offering 1-click **`Record implied price`**) as well as orphaned schedules and post-statement reconciled (`R`) splits.

<!-- screenshot
id: t01-consistency-check
view: home
theme: light
steps:
  - click: check-consistency-btn
annotations:
  - badge: 1
    testid: check-consistency-btn
    label: Run consistency audit
    placement: bottom
  - badge: 2
    testid: consistency-summary-bar
    label: Audited accounts, splits & prices
    placement: top
    tone: ok
  - badge: 3
    testid: consistency-clean-state
    label: Zero double-entry or reference issues
    placement: bottom
    tone: ok
-->

![Check Book Consistency Dialog](./images/t01-consistency-check.png)

---

## 4. Best Practices While Using Both Apps

1. **Close or Save Before Switching:** Treat your `.kmy` file as single-writer at a time — save in KMyMoney before opening/reloading in TwinEntry, and press `Cmd/Ctrl+S` (or **Export `.kmy`**) in TwinEntry before reopening in KMyMoney.
2. **Resolving External Conflicts Safely:** If desktop KMyMoney modifies your `.kmy` file on disk—or another device updates your **Google Drive** `.kmy` file—while you have unsaved edits in TwinEntry, pressing `Cmd/Ctrl+S` (or reopening the Drive-backed ledger) opens the session conflict dialog instead of silently overwriting your file. From there, you can **Merge Local Edits onto Disk File** (replaying your queued commands onto the latest disk or Drive revision, with partial-merge reporting if any edit conflicts), **Reload from Disk**, or **Overwrite Disk File**.

<!-- screenshot
id: t01-external-conflict-dialog
view: ledgers
theme: light
setup: external-disk-conflict
annotations:
  - badge: 1
    testid: conflict-merge-btn
    label: Replay queued local edits onto the updated disk file
    placement: top
    tone: ok
-->

![External Disk Conflict Dialog with Command-Log Merge](./images/t01-external-conflict-dialog.png)

3. **Supported Formats:** Use KMyMoney's standard `.kmy` (gzipped XML) or uncompressed `.xml` storage format rather than GPG-encrypted or SQLite `.sql` files.
4. **Return of Capital (`ReturnOfCapital`) Interop Note:** TwinEntry models Return of Capital as a 2-split brokerage-cash ↔ stock transaction (`shares="0"`, `value="-amount"`, `action="ReturnOfCapital"`) so cost basis is reduced without inflating ordinary income. Because upstream KMyMoney 5.x does not define a native `ReturnOfCapital` split action, desktop KMyMoney's `MyMoneyFile::consistencyCheck()` may flag `value != 0 && shares == 0` splits on those transactions even though they round-trip losslessly.
