// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { Page } from '@playwright/test';
import { applyLedgerCommand, parseAmountExpression } from '@twinentry/core';
import { encodeKmyBytes } from '@twinentry/kmy';
import { createHouseholdDemoLedger } from '@twinentry/kmy/fixtures';
import { TwinEntryPageDriver } from './te-page-driver.ts';
import { expect, test } from './test-fixture.ts';

const MOCK_DRIVE_STATE_KEY = '__te_e2e_drive_mock_v1';

interface MockDriveSerializedState {
  readonly fileId: string;
  readonly fileName: string;
  readonly parentFolderId: string;
  readonly revCounter: number;
  readonly headRevisionId: string;
  readonly md5Checksum: string;
  readonly modifiedTime: string;
  readonly bytesBase64: string;
  readonly backupsFolderCreated: boolean;
  readonly backupsFolderId: string;
  readonly backups: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly size: number;
  }>;
  readonly requests: ReadonlyArray<{
    readonly method: string;
    readonly url: string;
    readonly fileName?: string;
  }>;
}

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

async function installGoogleDriveMock(
  page: Page,
  initialBytesBase64: string,
  storageKey: string,
): Promise<void> {
  await page.addInitScript(
    ({ base64, key }) => {
      const toB64 = (u8: Uint8Array): string => {
        let bin = '';
        for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]);
        return btoa(bin);
      };
      const fromB64 = (b64: string): Uint8Array => {
        const bin = atob(b64);
        const out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out;
      };
      const indexOfBytes = (haystack: Uint8Array, needle: Uint8Array, from = 0): number => {
        outer: for (let i = from; i <= haystack.length - needle.length; i++) {
          for (let j = 0; j < needle.length; j++) {
            if (haystack[i + j] !== needle[j]) continue outer;
          }
          return i;
        }
        return -1;
      };
      const parseMultipart = (
        body: Uint8Array | string | undefined,
        contentType: string,
      ): { readonly metadata: Record<string, unknown>; readonly mediaBytes: Uint8Array } => {
        const rawBytes =
          typeof body === 'string' ? new TextEncoder().encode(body) : (body ?? new Uint8Array(0));
        const match = /boundary=([^\s;]+)/i.exec(contentType);
        const boundary = match?.[1] ?? '';
        const enc = new TextEncoder();
        const dec = new TextDecoder();
        const crlfCrlf = enc.encode('\r\n\r\n');
        const firstSep = indexOfBytes(rawBytes, crlfCrlf, 0);
        const boundaryMarker = enc.encode(`\r\n--${boundary}`);
        const secondBoundary = indexOfBytes(rawBytes, boundaryMarker, firstSep + 4);
        const metaJson = dec.decode(rawBytes.slice(firstSep + 4, secondBoundary));
        const secondHeaderEnd = indexOfBytes(rawBytes, crlfCrlf, secondBoundary);
        const epilogueLen = enc.encode(`\r\n--${boundary}--\r\n`).length;
        const mediaBytes = rawBytes.slice(secondHeaderEnd + 4, rawBytes.length - epilogueLen);
        return {
          metadata: JSON.parse(metaJson) as Record<string, unknown>,
          mediaBytes,
        };
      };

      const readState = (): MockDriveSerializedState => {
        const raw = localStorage.getItem(key);
        if (raw) return JSON.parse(raw) as MockDriveSerializedState;
        const init: MockDriveSerializedState = {
          fileId: 'drive-file-1',
          fileName: 'Household Cloud.kmy',
          parentFolderId: 'folder-1',
          revCounter: 1,
          headRevisionId: 'rev-1',
          md5Checksum: 'md5-rev-1',
          modifiedTime: '2026-04-15T12:00:00.000Z',
          bytesBase64: base64,
          backupsFolderCreated: false,
          backupsFolderId: 'backups-folder-1',
          backups: [],
          requests: [],
        };
        localStorage.setItem(key, JSON.stringify(init));
        return init;
      };
      const writeState = (next: MockDriveSerializedState): void => {
        localStorage.setItem(key, JSON.stringify(next));
      };
      readState();

      const makeJsonResponse = (data: unknown, status = 200) => ({
        ok: status >= 200 && status < 300,
        status,
        statusText: status === 200 ? 'OK' : 'Error',
        async json() {
          return data;
        },
        async text() {
          return JSON.stringify(data);
        },
        async arrayBuffer() {
          return new TextEncoder().encode(JSON.stringify(data)).buffer;
        },
      });

      const makeBytesResponse = (bytes: Uint8Array, status = 200) => ({
        ok: status >= 200 && status < 300,
        status,
        statusText: 'OK',
        async json() {
          return {};
        },
        async text() {
          return '';
        },
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
      });

      (window as unknown as { __teGoogleDriveMock?: unknown }).__teGoogleDriveMock = {
        async getAccessToken() {
          return 'mock-drive-token';
        },
        async pickFile() {
          const st = readState();
          return {
            fileId: st.fileId,
            fileName: st.fileName,
            parentFolderId: st.parentFolderId,
          };
        },
        async fetchImpl(
          input: string,
          init?: { method?: string; headers?: Record<string, string>; body?: Uint8Array | string },
        ) {
          const method = (init?.method ?? 'GET').toUpperCase();
          const url = new URL(input);
          const st = readState();
          const nextRequests = [...st.requests, { method, url: input }];

          // 1. Upload media PATCH (save main .kmy file)
          if (
            method === 'PATCH' &&
            url.hostname === 'www.googleapis.com' &&
            url.pathname === `/upload/drive/v3/files/${st.fileId}`
          ) {
            const contentType = init?.headers?.['Content-Type'] ?? '';
            const { mediaBytes } = parseMultipart(init?.body, contentType);
            const nextCounter = st.revCounter + 1;
            const nextRev = `rev-${nextCounter}`;
            const nextMd5 = `md5-${nextRev}-${mediaBytes.byteLength}`;
            const nextMod = new Date(Date.parse(st.modifiedTime) + 10_000).toISOString();
            const updated: MockDriveSerializedState = {
              ...st,
              revCounter: nextCounter,
              headRevisionId: nextRev,
              md5Checksum: nextMd5,
              modifiedTime: nextMod,
              bytesBase64: toB64(mediaBytes),
              requests: nextRequests,
            };
            writeState(updated);
            return makeJsonResponse({
              id: updated.fileId,
              name: updated.fileName,
              headRevisionId: updated.headRevisionId,
              md5Checksum: updated.md5Checksum,
              modifiedTime: updated.modifiedTime,
            });
          }

          // 2. Upload milestone snapshot POST (/upload/drive/v3/files)
          if (
            method === 'POST' &&
            url.hostname === 'www.googleapis.com' &&
            url.pathname === '/upload/drive/v3/files'
          ) {
            const contentType = init?.headers?.['Content-Type'] ?? '';
            const { metadata, mediaBytes } = parseMultipart(init?.body, contentType);
            const snapName = String(metadata.name ?? 'snapshot.kmy');
            const snapId = `backup-file-${st.backups.length + 1}`;
            const updated: MockDriveSerializedState = {
              ...st,
              backups: [...st.backups, { id: snapId, name: snapName, size: mediaBytes.byteLength }],
              requests: [...st.requests, { method, url: input, fileName: snapName }],
            };
            writeState(updated);
            return makeJsonResponse({
              id: snapId,
              name: snapName,
              headRevisionId: `bkp-rev-${updated.backups.length}`,
              md5Checksum: `md5-${snapId}`,
              modifiedTime: new Date().toISOString(),
            });
          }

          // 3. Create backups folder POST (/drive/v3/files)
          if (
            method === 'POST' &&
            url.hostname === 'www.googleapis.com' &&
            url.pathname === '/drive/v3/files'
          ) {
            const updated: MockDriveSerializedState = {
              ...st,
              backupsFolderCreated: true,
              requests: nextRequests,
            };
            writeState(updated);
            return makeJsonResponse({
              id: st.backupsFolderId,
              name: 'backups',
            });
          }

          // 4. List files / backups folder GET (/drive/v3/files?q=...)
          if (method === 'GET' && url.pathname === '/drive/v3/files') {
            writeState({ ...st, requests: nextRequests });
            const q = url.searchParams.get('q') ?? '';
            if (q.includes("name = 'backups'")) {
              return makeJsonResponse({
                files: st.backupsFolderCreated ? [{ id: st.backupsFolderId, name: 'backups' }] : [],
              });
            }
            return makeJsonResponse({
              files: st.backups.map((b) => ({ id: b.id, name: b.name })),
            });
          }

          // 5. Get file media or metadata GET (/drive/v3/files/{id})
          if (method === 'GET' && url.pathname === `/drive/v3/files/${st.fileId}`) {
            writeState({ ...st, requests: nextRequests });
            if (url.searchParams.get('alt') === 'media') {
              return makeBytesResponse(fromB64(st.bytesBase64));
            }
            return makeJsonResponse({
              id: st.fileId,
              name: st.fileName,
              headRevisionId: st.headRevisionId,
              md5Checksum: st.md5Checksum,
              modifiedTime: st.modifiedTime,
              parents: [st.parentFolderId],
            });
          }

          return makeJsonResponse(
            { error: { message: `Unhandled mock Drive request: ${method} ${input}` } },
            404,
          );
        },
      };
    },
    { base64: initialBytesBase64, key: storageKey },
  );
}

test.describe('M6 Google Drive Cloud File Sync & Reconciliation Milestone Backups', () => {
  test('opens from Google Drive, saves with optimistic revision updates, persists across reload, merges remote conflict, and archives milestone backup', async ({
    page,
  }) => {
    const baseState = createHouseholdDemoLedger();
    const initialKmyBytes = await encodeKmyBytes(baseState, { compress: true });
    const initialB64 = bytesToBase64(initialKmyBytes);

    // Prepare a remote Drive state with an extra transaction for conflict-merge testing
    const amt = parseAmountExpression('37.50')!;
    const negAmt = { num: -amt.num, denom: amt.denom };
    const remoteState = applyLedgerCommand(baseState, {
      type: 'upsert-transaction',
      transaction: {
        postDate: '2026-04-14',
        commodity: 'USD',
        memo: 'Remote Drive Desktop Entry',
        splits: [
          {
            accountId: 'A000001',
            payeeId: 'P000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: negAmt,
            shares: negAmt,
            memo: 'Remote Drive Desktop Entry',
          },
          {
            accountId: 'A000025',
            payeeId: 'P000002',
            tagIds: [],
            reconcileState: 'not-reconciled',
            value: amt,
            shares: amt,
          },
        ],
      },
    });
    const remoteB64 = bytesToBase64(await encodeKmyBytes(remoteState, { compress: true }));

    await installGoogleDriveMock(page, initialB64, MOCK_DRIVE_STATE_KEY);

    const driver = new TwinEntryPageDriver(page);
    await page.goto('/?view=ledgers');
    await driver.waitForUiSettled();

    // 1. Open from Google Drive via <te-welcome-screen>
    await expect(page.getByTestId('welcome-open-drive-btn')).toBeVisible();
    await page.getByTestId('welcome-open-drive-btn').click();
    await driver.waitForUiSettled();

    await expect(page.getByTestId('book-pill')).toContainText('Household Cloud.kmy');
    await expect(page.getByTestId('durability-badge')).toHaveText('Synced');
    await expect(page.getByTestId('save-kmy-btn')).toHaveText('Save');

    // 2. Dirty -> Unsaved -> Cmd/Ctrl+S -> Synced -> Reload + Google Drive badge in Recent Ledgers
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-payee-input').fill('Ballard Town Market');
    await page.getByTestId('entry-amount-input').fill('21.25');
    await page.getByTestId('entry-memo-input').fill('Drive Sync Local Entry 1');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    await expect(page.getByText('Drive Sync Local Entry 1')).toBeVisible();
    await expect(page.getByTestId('unsaved-badge')).toHaveText('Unsaved');

    await page.keyboard.press('ControlOrMeta+s');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('durability-badge')).toHaveText('Synced');

    const afterSaveMock = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? '{}') as MockDriveSerializedState,
      MOCK_DRIVE_STATE_KEY,
    );
    expect(afterSaveMock.headRevisionId).toBe('rev-2');
    expect(afterSaveMock.requests.some((r) => r.method === 'PATCH')).toBe(true);

    // Wait past IDB debounce, reload, verify Synced and Google Drive badge in Start Picker
    await page.waitForTimeout(350);
    await page.reload();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('durability-badge')).toHaveText('Synced');
    await expect(page.getByText('Drive Sync Local Entry 1')).toBeVisible();

    await page.getByTestId('book-pill').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('welcome-screen')).toBeVisible();
    const driveCard = page.getByTestId('recent-ledger-card').filter({
      hasText: 'Household Cloud.kmy',
    });
    await expect(driveCard.getByTestId('recent-source-badge')).toHaveText('Google Drive');
    await driveCard.getByTestId('recent-open-btn').click();
    await driver.waitForUiSettled();

    // 3. Make a local edit + advance remote Drive state -> passive window focus check opens conflict dialog -> Merge
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-payee-input').fill('Fremont Roasters Cafe');
    await page.getByTestId('entry-amount-input').fill('6.75');
    await page.getByTestId('entry-memo-input').fill('Drive Local Pending Merge');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('unsaved-badge')).toHaveText('Unsaved');

    await page.evaluate(
      ({ key, nextB64 }) => {
        const cur = JSON.parse(localStorage.getItem(key) ?? '{}') as MockDriveSerializedState;
        localStorage.setItem(
          key,
          JSON.stringify({
            ...cur,
            revCounter: 3,
            headRevisionId: 'rev-3',
            md5Checksum: 'md5-rev-3',
            modifiedTime: new Date(Date.parse(cur.modifiedTime) + 60_000).toISOString(),
            bytesBase64: nextB64,
          }),
        );
        window.dispatchEvent(new Event('focus'));
      },
      { key: MOCK_DRIVE_STATE_KEY, nextB64: remoteB64 },
    );
    await driver.waitForUiSettled();

    await expect(page.getByTestId('conflict-modal')).toBeVisible();
    await page.getByTestId('conflict-merge-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('conflict-modal')).not.toBeVisible();

    await expect(page.getByText('Remote Drive Desktop Entry')).toBeVisible();
    await expect(page.getByText('Drive Local Pending Merge')).toBeVisible();

    await page.getByTestId('save-kmy-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('durability-badge')).toHaveText('Synced');

    // 4. Finish reconciliation on Drive-backed book -> archives immutable backups/YYYY-MM-DD-reconciled.kmy
    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('reconcile-setup-continue-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('finish-reconcile-btn').click();
    await driver.waitForUiSettled();

    await expect(page.locator('te-global-dialogs sbus-toast')).toContainText(
      'Saved milestone backup backups/2026-04-30-reconciled.kmy',
    );
    const afterBackupMock = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) ?? '{}') as MockDriveSerializedState,
      MOCK_DRIVE_STATE_KEY,
    );
    expect(afterBackupMock.backupsFolderCreated).toBe(true);
    expect(afterBackupMock.backups.some((b) => b.name === '2026-04-30-reconciled.kmy')).toBe(true);
    expect(
      afterBackupMock.requests.some(
        (r) => r.method === 'POST' && r.fileName === '2026-04-30-reconciled.kmy',
      ),
    ).toBe(true);
  });

  test('prompts 1-click Download Milestone Backup on local/manual book after finish-reconciliation', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await page.goto('/?view=ledgers');
    await driver.waitForUiSettled();

    await page.getByTestId('welcome-load-demo-btn').click();
    await driver.waitForUiSettled();

    await page.getByTestId('start-reconcile-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('reconcile-setup-continue-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('finish-reconcile-btn').click();
    await driver.waitForUiSettled();

    const downloadBtn = page.getByTestId('download-milestone-backup-btn');
    await expect(downloadBtn).toBeVisible();
    await expect(downloadBtn).toHaveText('Download Milestone Backup');

    const downloadPromise = page.waitForEvent('download');
    await downloadBtn.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/-2026-04-30-reconciled\.kmy$/);
    await expect(downloadBtn).toHaveCount(0);
  });

  test('opens Settings -> Cloud / Google Drive instead of erroring when Drive Client ID is not configured', async ({
    page,
  }) => {
    const driver = new TwinEntryPageDriver(page);
    await page.goto('/');
    await driver.waitForUiSettled();

    // Clicking Open from Google Drive on the Start Picker opens Settings -> Cloud / Google Drive
    await page.getByTestId('welcome-open-drive-btn').click();
    await driver.waitForUiSettled();

    await expect(page.getByTestId('settings-panel-cloud')).toBeVisible();
    await expect(page.getByTestId('settings-gdrive-client-id-input')).toBeVisible();
    const saveOpenDriveBtn = page.getByTestId('settings-save-open-drive-btn');
    await expect(saveOpenDriveBtn).toBeVisible();
    await expect(saveOpenDriveBtn).toBeDisabled();
    await expect(page.locator('te-global-dialogs sbus-toast')).toHaveText('');

    // Cancel and verify the topbar Drive… button also opens Settings -> Cloud / Google Drive
    await page.getByTestId('settings-cancel-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('open-drive-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('settings-panel-cloud')).toBeVisible();

    // Entering a Client ID enables Save & Open Drive… and triggers Google Picker after saving
    await page
      .getByTestId('settings-gdrive-client-id-input')
      .fill('123456-demo.apps.googleusercontent.com');
    await expect(saveOpenDriveBtn).toBeEnabled();

    await page.evaluate(() => {
      const w = window as Window & {
        __teDrivePickCalls?: number;
        __teGoogleDriveMock?: {
          getAccessToken?: () => string;
          pickFile?: () => null;
        };
      };
      w.__teDrivePickCalls = 0;
      w.__teGoogleDriveMock = {
        getAccessToken: () => 'mock-after-save-token',
        pickFile: () => {
          w.__teDrivePickCalls = (w.__teDrivePickCalls ?? 0) + 1;
          return null;
        },
      };
    });

    await saveOpenDriveBtn.click();
    await driver.waitForUiSettled();

    const stored = await page.evaluate(() => localStorage.getItem('twin-entry:settings:v1'));
    expect(stored).toContain('123456-demo.apps.googleusercontent.com');
    const pickCalls = await page.evaluate(
      () => (window as Window & { __teDrivePickCalls?: number }).__teDrivePickCalls ?? 0,
    );
    expect(pickCalls).toBe(1);
  });

  test('uploads an open local ledger to Google Drive (My Drive root and chosen folder) and binds future saves', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const w = window as Window & {
        __teUploadState?: {
          createdFiles: Array<{ id: string; name: string; parents?: string[] }>;
          patchedUrls: string[];
          folderPickCalls: number;
          lastBytesSize: number;
        };
        __teGoogleDriveMock?: {
          getAccessToken?: () => string;
          pickFolder?: () => { folderId: string; folderName: string; driveId?: string };
          fetchImpl?: (
            input: string,
            init?: {
              method?: string;
              headers?: Record<string, string>;
              body?: Uint8Array | string;
            },
          ) => Promise<{
            ok: boolean;
            status: number;
            json: () => Promise<unknown>;
            text: () => Promise<string>;
            arrayBuffer: () => Promise<ArrayBuffer>;
          }>;
        };
      };

      const state = {
        createdFiles: [] as Array<{ id: string; name: string; parents?: string[] }>,
        patchedUrls: [] as string[],
        folderPickCalls: 0,
        lastBytesSize: 0,
      };
      w.__teUploadState = state;

      function parseMultipartMeta(body: Uint8Array): { name?: string; parents?: string[] } {
        const text = new TextDecoder().decode(body);
        const match = /Content-Type: application\/json[^\r\n]*\r\n\r\n([^\r\n]+)/i.exec(text);
        return match ? (JSON.parse(match[1]) as { name?: string; parents?: string[] }) : {};
      }

      w.__teGoogleDriveMock = {
        getAccessToken: () => 'mock-upload-token',
        pickFolder: () => {
          state.folderPickCalls += 1;
          return { folderId: 'folder-finances-1', folderName: 'Finances', driveId: 'shared-1' };
        },
        fetchImpl: async (input, init = {}) => {
          const method = (init.method ?? 'GET').toUpperCase();
          const makeJson = (data: unknown) => ({
            ok: true,
            status: 200,
            json: async () => data,
            text: async () => JSON.stringify(data),
            arrayBuffer: async () => new ArrayBuffer(0),
          });

          if (method === 'POST' && input.includes('/upload/drive/v3/files')) {
            const body = init.body instanceof Uint8Array ? init.body : new Uint8Array();
            state.lastBytesSize = body.byteLength;
            const meta = parseMultipartMeta(body);
            const id = `created-drive-${state.createdFiles.length + 1}`;
            state.createdFiles.push({
              id,
              name: meta.name ?? 'Ledger.kmy',
              ...(meta.parents ? { parents: meta.parents } : {}),
            });
            return makeJson({
              id,
              name: meta.name ?? 'Ledger.kmy',
              headRevisionId: `rev-init-${state.createdFiles.length}`,
              modifiedTime: '2026-04-15T12:00:00.000Z',
              parents: meta.parents ?? ['root'],
              ...(meta.parents ? { driveId: 'shared-1' } : {}),
            });
          }

          if (method === 'GET' && input.includes('fields=')) {
            const latest = state.createdFiles[state.createdFiles.length - 1];
            return makeJson({
              id: latest?.id ?? 'created-drive-1',
              name: latest?.name ?? 'Maple Household.kmy',
              headRevisionId: `rev-init-${state.createdFiles.length}`,
              modifiedTime: '2026-04-15T12:00:00.000Z',
            });
          }

          if (method === 'PATCH' && input.includes('/upload/drive/v3/files/')) {
            state.patchedUrls.push(input);
            const latest = state.createdFiles[state.createdFiles.length - 1];
            return makeJson({
              id: latest?.id ?? 'created-drive-1',
              name: latest?.name ?? 'Maple Household.kmy',
              headRevisionId: `rev-patch-${state.patchedUrls.length}`,
              modifiedTime: '2026-04-15T12:05:00.000Z',
            });
          }

          return {
            ok: false,
            status: 404,
            json: async () => ({}),
            text: async () => 'Not found',
            arrayBuffer: async () => new ArrayBuffer(0),
          };
        },
      };
    });

    const driver = new TwinEntryPageDriver(page);
    await page.goto('/?view=ledgers');
    await driver.waitForUiSettled();

    // Load a local book, then open the Drive ▾ menu and save to a chosen Drive folder
    await page.getByTestId('welcome-load-demo-btn').click();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('open-drive-btn')).toHaveText('Drive ▾');

    await page.getByTestId('open-drive-btn').click();
    await expect(page.getByTestId('drive-menu-save-folder-btn')).toBeVisible();
    await page.getByTestId('drive-menu-save-folder-btn').click();
    await driver.waitForUiSettled();

    await expect(page.getByTestId('durability-badge')).toHaveText('Synced');
    await expect(page.getByTestId('save-kmy-btn')).toHaveText('Save');

    // Also verify 1-click Save Copy to My Drive root works from the menu
    await page.getByTestId('open-drive-btn').click();
    await page.getByTestId('drive-menu-save-root-btn').click();
    await driver.waitForUiSettled();

    // Make an edit and press Cmd/Ctrl+S -> PATCH goes straight to the bound Drive file
    await page.getByTestId('new-transaction-btn').click();
    await driver.waitForUiSettled();
    await page.getByTestId('entry-payee-input').fill('Ballard Town Market');
    await page.getByTestId('entry-amount-input').fill('19.99');
    await page.getByTestId('entry-memo-input').fill('Uploaded Book Edit');
    await page.getByTestId('entry-save-btn').click();
    await driver.waitForUiSettled();

    await page.keyboard.press('ControlOrMeta+s');
    await driver.waitForUiSettled();
    await expect(page.getByTestId('durability-badge')).toHaveText('Synced');

    const uploadState = await page.evaluate(
      () =>
        (
          window as Window & {
            __teUploadState?: {
              createdFiles: Array<{ id: string; name: string; parents?: string[] }>;
              patchedUrls: string[];
              folderPickCalls: number;
              lastBytesSize: number;
            };
          }
        ).__teUploadState,
    );
    expect(uploadState?.folderPickCalls).toBe(1);
    expect(uploadState?.createdFiles).toHaveLength(2);
    expect(uploadState?.createdFiles[0].parents).toEqual(['folder-finances-1']);
    expect(uploadState?.createdFiles[1].parents).toBeUndefined();
    expect(uploadState?.patchedUrls).toHaveLength(1);
    expect(uploadState?.patchedUrls[0]).toContain('/upload/drive/v3/files/created-drive-2?');
    expect(uploadState?.lastBytesSize ?? 0).toBeGreaterThan(100);

    // Reloading right after saving to Drive must open cleanly with zero false conflict dialog
    await page.reload();
    await driver.waitForUiSettled();
    await expect(page.getByTestId('conflict-modal')).toHaveCount(0);
    await expect(page.getByText('Uploaded Book Edit')).toBeVisible();
  });
});
