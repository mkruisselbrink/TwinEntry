# 08. Syncing Ledgers with Google Drive

TwinEntry can open, edit, and save your `.kmy` or `.xml` ledger directly in **Google Drive** (including both **My Drive** and **Shared Drives**) from any modern desktop or tablet browser — with zero TwinEntry backend server.

Your browser talks directly to Google Drive using the least-privilege `https://www.googleapis.com/auth/drive.file` OAuth scope, so TwinEntry can only access the ledger file you explicitly pick through Google Picker and the `backups/` snapshots TwinEntry creates alongside it.

---

## 1. One-Time Google Cloud OAuth Setup

Because TwinEntry is a 100% client-side application (and may be self-hosted on `localhost`, GitHub Pages, or your own domain), you supply a **Google Cloud OAuth 2.0 Web Client ID** (and optionally a **Browser API Key** from the same Cloud project for Google Picker) once. No backend server or client secret is required. TwinEntry automatically derives the numeric Cloud Project Number (`appId`) from your Client ID to bind `drive.file` permissions.

1. **Create (or select) a Google Cloud project:**
   - Open the [Google Cloud Console](https://console.cloud.google.com/) and create a new project (for example, `TwinEntry Personal`).
2. **Enable the two required APIs:**
   - Go to **APIs & Services → Library**, search for and enable:
     - **Google Drive API**
     - **Google Picker API**
3. **Configure the OAuth consent screen:**
   - Open **Google Auth Platform → Branding / Audience** (or **APIs & Services → OAuth consent screen**).
   - Choose **External** (or **Internal** if you use a Google Workspace organization and want to restrict access to your org).
   - Fill in an App Name (e.g., `TwinEntry`) and your support/developer email.
   - Under **Data Access / Scopes**, add `https://www.googleapis.com/auth/drive.file`.
   - While the app stays in **Testing** publishing status (no Google verification review needed for personal or family use), open **Audience → Test users** and add the Google account email address(es) that will open ledgers from Drive.
4. **Create an OAuth 2.0 Web Client ID:**
   - Open **Google Auth Platform → Clients** (or **APIs & Services → Credentials → Create Credentials → OAuth client ID**).
   - Set **Application type** to **Web application**.
   - Under **Authorized JavaScript origins**, add the exact origin(s) where you run TwinEntry (no trailing slash or path):
     - Local development: `http://localhost:5173`
     - GitHub Pages: `https://<your-github-username>.github.io`
     - Self-hosted domain: `https://finances.example.com`
   - Leave **Authorized redirect URIs** blank (TwinEntry uses the Google Identity Services browser token client, not server redirects).
   - Click **Create** and copy the generated **Client ID** (`<id>.apps.googleusercontent.com`).
5. **Create a Browser API Key for Google Picker (recommended):**
   - Go to **APIs & Services → Credentials → Create Credentials → API key**.
   - Click the created key, restrict **Application restrictions** to **Websites** matching your TwinEntry origin(s) (e.g. `http://localhost:5173/*` or `https://<your-github-username>.github.io/*`), and restrict **API restrictions** to **Google Picker API**.
   - Copy the `AIza…` key so you can paste it into **Google Picker API Key (Optional)** in TwinEntry.

> [!TIP]
> You do **not** need to submit your personal OAuth app for Google public verification. Keeping it in **Testing** mode with your own Google account(s) listed under **Test users** works indefinitely for personal or family use.

---

## 2. Configure TwinEntry

You can configure the Client ID directly in the browser (Option A) or bake a default into a self-hosted static build (Option B).

### Option A: Per-Browser Configuration in `Settings` (Recommended for Most Users)

1. Click **`Drive…`** in the top bar (or **`Open from Google Drive…`** on the Start Picker) — when no Client ID is configured yet, TwinEntry automatically opens **`Settings`** directly to the **`Cloud / Google Drive`** tab with a **`Save & Open Drive…`** action. (You can also open **`Settings`** manually or via `Cmd/Ctrl + K` → **Open Settings…** and switch to **`Cloud / Google Drive`**.)
2. Paste your `<id>.apps.googleusercontent.com` Client ID into **Google Drive OAuth Client ID** (and optionally paste your `AIza…` Browser API Key into **Google Picker API Key (Optional)**).
3. Click **`Save & Open Drive…`** to save and launch Google Picker immediately, or **`Save Settings`** / **`Save Only`** to save for later.

<!-- screenshot
id: t08-settings-google-drive
view: home
theme: light
steps:
  - click: open-drive-btn
annotations:
  - badge: 1
    testid: settings-tab-cloud
    label: Opens directly on Cloud / Google Drive
    placement: right
  - badge: 2
    testid: settings-gdrive-client-id-input
    label: Paste your OAuth 2.0 Web Client ID
    placement: left
  - badge: 3
    testid: settings-save-open-drive-btn
    label: Save locally and open Drive Picker
    placement: bottom
    tone: ok
-->

![Settings Dialog — Cloud / Google Drive Tab](./images/t08-settings-google-drive.png)

> [!NOTE]
> Your Google Drive OAuth Client ID is stored only in your browser's `localStorage` (`twin-entry:settings:v1`) and is never written into `.kmy` files. Access tokens obtained during sign-in are kept strictly in memory for the current tab session.

### Option B: Build-Time Default for Self-Hosted Static Deployments

If you host TwinEntry for yourself or a household/organization (for example, on GitHub Pages or a private web server), you can bake in a default Client ID at build time via `VITE_GOOGLE_CLIENT_ID`:

```bash
VITE_GOOGLE_CLIENT_ID=1234567890-abcdef.apps.googleusercontent.com \
VITE_GOOGLE_API_KEY=AIzaSyExamplePickerKey \
npm run build
```

When both are set, values saved in **`Settings → Cloud / Google Drive`** override `VITE_GOOGLE_CLIENT_ID` and `VITE_GOOGLE_API_KEY` for that browser.

---

## 3. Opening, Uploading, Editing, and Saving a Google Drive Ledger

### Option 1: Upload Your Currently Open Ledger to Google Drive

If you already have a local `.kmy` file or blank/demo book open in TwinEntry:

1. Click **`Drive ▾`** in the top bar.
2. Choose either:
   - **`Save Book to My Drive`** — uploads `<bookName>.kmy` straight to your **My Drive** root in one click.
   - **`Save Book to Drive Folder…`** — opens Google Picker's folder view (**My Drive** and **Shared drives** tabs) so you can choose a destination folder, then uploads `<bookName>.kmy` there.
3. TwinEntry binds the active ledger to the newly created Google Drive `fileId` and switches the durability badge to green **`Synced`**. Future **`Cmd/Ctrl + S`** saves and post-reconciliation **`backups/`** snapshots go directly to Google Drive.

### Option 2: Open an Existing `.kmy` / `.xml` File from Google Drive

1. In TwinEntry, click **`Open from Google Drive…`** on the Start Picker — or **`Drive ▾` → `Open from Google Drive…`** in the top bar.
2. Approve the Google sign-in prompt (`drive.file` scope) and select your `.kmy` or `.xml` file from the **My Drive** or **Shared drives** tab in **Google Picker**.
3. TwinEntry downloads the file, records its Drive `fileId` and `headRevisionId` in local `IndexedDB`, and shows a green **`Synced`** badge beside the book name (with a **`Google Drive`** source badge in the Start / Recent Ledgers Picker).
4. **Offline-safe editing & explicit saving:**
   - Every edit autosaves immediately to local `IndexedDB` so refreshing or going offline never loses work, and the top bar badge switches to amber **`Unsaved`**.
   - Press **`Cmd/Ctrl + S`** (or click **`Save`**) to upload the updated `.kmy` file back to Google Drive. TwinEntry checks the remote revision first and returns the badge to **`Synced`** once uploaded.
   - Reopening TwinEntry later restores your Drive binding automatically from `IndexedDB` without re-picking the file (Google may prompt to refresh your in-memory OAuth token once per session or after expiry).

---

## 4. Multi-Device Conflict Resolution & Automatic Milestone Backups

### Optimistic Locking & Command-Log Merge

TwinEntry checks Google Drive's `headRevisionId` whenever you reopen a Drive-backed ledger, refocus the tab, or press `Cmd/Ctrl + S`. If another device (or desktop KMyMoney syncing through Google Drive for Desktop) saved a newer version while you have local edits queued, TwinEntry stops before overwriting and opens the session conflict dialog:

- **Merge Local Edits onto Disk File** — Downloads the latest Drive revision and replays your queued local commands on top of it (reporting any partially conflicting commands cleanly before saving).
- **Reload from Disk** — Discards local unsaved edits and loads the latest Drive revision.
- **Overwrite Disk File** — Replaces the remote Drive file with your current local ledger state.

### Automatic Post-Reconciliation Milestone Snapshots

Whenever you click **`Finish Reconciliation`** on a Google Drive-backed ledger, TwinEntry automatically saves an immutable snapshot to a sibling **`backups/`** folder next to your `.kmy` file in Drive:

- Snapshot path: `backups/YYYY-MM-DD-reconciled.kmy` (using the statement closing date).
- Existing backups are **never overwritten** — if a snapshot with the same filename already exists, TwinEntry appends `-HHMMSS` (and `-(2)`, `-(3)`, … if needed) so every reconciled checkpoint remains preserved.
- Works in both personal **My Drive** folders and **Shared Drives**.

---

## 5. Troubleshooting

| Symptom                                                                       | Cause & Fix                                                                                                                                                                                                                                                                                                                                    |
| :---------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`Drive…` opens `Settings → Cloud / Google Drive` instead of Google Picker** | No Google Drive OAuth Client ID is configured yet — paste your OAuth 2.0 Web Client ID and click **`Save & Open Drive…`** (or rebuild with `VITE_GOOGLE_CLIENT_ID`).                                                                                                                                                                           |
| **`Error 400: origin_mismatch` / sign-in fails immediately**                  | Add the exact browser origin (`scheme://host[:port]`, no trailing slash) to **Authorized JavaScript origins** on your OAuth Web Client ID in Google Cloud Console. Changes can take a few minutes to propagate.                                                                                                                                |
| **`Access blocked: app has not completed the Google verification process`**   | In Google Cloud Console under **Google Auth Platform → Audience → Test users**, add the Google account you are signing in with.                                                                                                                                                                                                                |
| **Sign-in popup never appears**                                               | Allow popups for your TwinEntry origin in your browser's site settings; Google Identity Services opens the OAuth consent flow in a popup triggered by clicking **`Drive…`**.                                                                                                                                                                   |
| **Google Picker shows "No documents" or a 403 / 404 error after picking**     | Confirm both **Google Drive API** and **Google Picker API** are enabled in the same Google Cloud project as your OAuth Client ID, add a Browser API Key under **Google Picker API Key (Optional)** in **`Settings → Cloud / Google Drive`**, and use the **My Drive** tab for personal files or **Shared drives** for Workspace Shared Drives. |
| **Want to switch Google accounts or disconnect a browser**                    | Reload the tab to clear the in-memory OAuth token, or clear **Google Drive OAuth Client ID** in **`Settings → Cloud / Google Drive`**.                                                                                                                                                                                                         |
