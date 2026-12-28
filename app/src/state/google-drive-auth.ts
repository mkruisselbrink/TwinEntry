// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Google Identity Services (`gsi/client`) OAuth2 token acquisition for Google Drive
 * (`https://www.googleapis.com/auth/drive.file` least-privilege scope), Client ID
 * resolution (`'twin-entry:settings:v1'` -> `VITE_GOOGLE_CLIENT_ID`), and deterministic
 * `window.__teGoogleDriveMock` hooks for Vitest / Playwright testing.
 */

import type { GoogleDriveFetchLike, GoogleDriveFileRef } from '@twinentry/state';
import { readStorageJson, type StorageLike } from 'stagebus/state';

/** Least-privilege Google Drive OAuth2 scope granting access only to user-picked or created files. */
export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

/** Shared `localStorage` key for TwinEntry preferences (`AppSettings`, including `googleDriveClientId`). */
export const DRIVE_SETTINGS_STORAGE_KEY = 'twin-entry:settings:v1';

const GSI_CLIENT_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

/** Folder selected via Google Picker for uploading a new `.kmy` ledger. */
export interface GoogleDriveFolderRef {
  readonly folderId: string;
  readonly folderName: string;
  readonly driveId?: string;
}

/** Injectable test/E2E hook exposed on `window.__teGoogleDriveMock` for zero-network verification. */
export interface GoogleDriveMockHook {
  readonly getAccessToken?: () => Promise<string> | string;
  readonly pickFile?: () => Promise<GoogleDriveFileRef | null> | GoogleDriveFileRef | null;
  readonly pickFolder?: () => Promise<GoogleDriveFolderRef | null> | GoogleDriveFolderRef | null;
  readonly fetchImpl?: GoogleDriveFetchLike;
}

/** Options accepted by {@link requestGoogleDriveAccessToken}. */
export interface RequestGoogleDriveTokenOptions {
  readonly forceRefresh?: boolean;
  readonly clientId?: string;
  readonly mock?: GoogleDriveMockHook | null;
  readonly storage?: Pick<StorageLike, 'getItem'> | null;
}

interface StoredClientIdSettings {
  readonly googleDriveClientId?: unknown;
  readonly googleDriveApiKey?: unknown;
}

interface GisTokenResponse {
  readonly access_token?: string;
  readonly expires_in?: number;
  readonly error?: string;
  readonly error_description?: string;
}

interface GisTokenClient {
  requestAccessToken(overrideConfig?: { readonly prompt?: string }): void;
}

interface GisAccountsOAuth2 {
  initTokenClient(config: {
    readonly client_id: string;
    readonly scope: string;
    readonly callback: (response: GisTokenResponse) => void;
    readonly error_callback?: (error: {
      readonly type?: string;
      readonly message?: string;
    }) => void;
  }): GisTokenClient;
}

interface GoogleGlobalWithAccounts {
  readonly accounts?: {
    readonly oauth2?: GisAccountsOAuth2;
  };
}

interface CachedTokenState {
  readonly token: string;
  readonly clientId: string;
  readonly expiresAtMs: number;
}

let cachedTokenState: CachedTokenState | null = null;
let gsiScriptPromise: Promise<void> | null = null;

function readEnvVar(key: string): string {
  try {
    const env = (import.meta as unknown as { readonly env?: Record<string, string | undefined> })
      .env;
    return typeof env?.[key] === 'string' ? env[key].trim() : '';
  } catch {
    return '';
  }
}

/** Returns the active `window.__teGoogleDriveMock` hook when installed by tests. */
export function getGoogleDriveMock(): GoogleDriveMockHook | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.__teGoogleDriveMock;
}

/** Returns the mocked `fetchImpl` from `window.__teGoogleDriveMock`, if provided. */
export function getGoogleDriveFetchImpl(): GoogleDriveFetchLike | undefined {
  return getGoogleDriveMock()?.fetchImpl;
}

/**
 * Resolves the Google OAuth Client ID from `localStorage` (`'twin-entry:settings:v1'` ->
 * `googleDriveClientId`), falling back to `import.meta.env.VITE_GOOGLE_CLIENT_ID`.
 */
export function getGoogleDriveClientId(storage?: Pick<StorageLike, 'getItem'> | null): string {
  const settings = readStorageJson<StoredClientIdSettings>(DRIVE_SETTINGS_STORAGE_KEY, storage);
  if (settings && typeof settings.googleDriveClientId === 'string') {
    const configured = settings.googleDriveClientId.trim();
    if (configured) return configured;
  }
  return readEnvVar('VITE_GOOGLE_CLIENT_ID');
}

/**
 * Resolves the optional Google Picker Browser API Key from `localStorage`
 * (`'twin-entry:settings:v1'` -> `googleDriveApiKey`), falling back to `VITE_GOOGLE_API_KEY`.
 */
export function getGoogleDriveApiKey(storage?: Pick<StorageLike, 'getItem'> | null): string {
  const settings = readStorageJson<StoredClientIdSettings>(DRIVE_SETTINGS_STORAGE_KEY, storage);
  if (settings && typeof settings.googleDriveApiKey === 'string') {
    const configured = settings.googleDriveApiKey.trim();
    if (configured) return configured;
  }
  return readEnvVar('VITE_GOOGLE_API_KEY');
}

/**
 * Extracts the numeric Google Cloud Project Number (`appId`) from an OAuth 2.0 Web Client ID
 * (`"<projectNumber>-<suffix>.apps.googleusercontent.com"`), required by Google Picker when
 * using the least-privilege `drive.file` scope.
 */
export function deriveGoogleAppIdFromClientId(clientId: string): string {
  const match = /^(\d+)-/.exec(clientId.trim());
  return match ? match[1] : '';
}

/**
 * Returns `true` when Google Drive can be opened immediately (either an OAuth Client ID is
 * configured via Settings / `VITE_GOOGLE_CLIENT_ID`, or a test mock is installed).
 */
export function isGoogleDriveConfigured(storage?: Pick<StorageLike, 'getItem'> | null): boolean {
  const mock = getGoogleDriveMock();
  return Boolean(
    getGoogleDriveClientId(storage) || mock?.pickFile || mock?.pickFolder || mock?.getAccessToken,
  );
}

/** Clears the cached in-memory Google Drive OAuth2 access token. */
export function clearCachedGoogleDriveToken(): void {
  cachedTokenState = null;
}

function getGoogleAccountsOAuth2(): GisAccountsOAuth2 | null {
  const g = (globalThis as { readonly google?: GoogleGlobalWithAccounts }).google;
  return g?.accounts?.oauth2 ?? null;
}

function ensureGsiClientLoaded(): Promise<void> {
  if (getGoogleAccountsOAuth2()) {
    return Promise.resolve();
  }
  if (typeof document === 'undefined') {
    return Promise.reject(
      new Error('Google Identity Services requires a browser document environment.'),
    );
  }
  if (gsiScriptPromise) {
    return gsiScriptPromise;
  }

  gsiScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GSI_CLIENT_SCRIPT_URL}"]`,
    );
    if (existing) {
      if (getGoogleAccountsOAuth2()) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gsiScriptPromise = null;
          reject(new Error('Failed to load Google Identity Services (gsi/client).'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GSI_CLIENT_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gsiScriptPromise = null;
      reject(new Error('Failed to load Google Identity Services (gsi/client).'));
    };
    document.head.appendChild(script);
  });

  return gsiScriptPromise;
}

/**
 * Acquires a Google Drive OAuth2 access token scoped to `drive.file`, consulting
 * `window.__teGoogleDriveMock.getAccessToken` first for deterministic tests.
 */
export async function requestGoogleDriveAccessToken(
  options: RequestGoogleDriveTokenOptions = {},
): Promise<string> {
  const mock = options.mock === undefined ? getGoogleDriveMock() : options.mock;
  if (mock?.getAccessToken) {
    const token = await mock.getAccessToken();
    if (!token) {
      throw new Error('Mock Google Drive OAuth provider returned an empty access token.');
    }
    return token;
  }

  const clientId = (options.clientId ?? getGoogleDriveClientId(options.storage)).trim();
  if (!clientId) {
    throw new Error(
      'Google Drive Client ID is not configured. Configure googleDriveClientId in Settings or VITE_GOOGLE_CLIENT_ID.',
    );
  }

  if (
    !options.forceRefresh &&
    cachedTokenState &&
    cachedTokenState.clientId === clientId &&
    cachedTokenState.expiresAtMs > Date.now() + 60_000
  ) {
    return cachedTokenState.token;
  }

  await ensureGsiClientLoaded();
  const oauth2 = getGoogleAccountsOAuth2();
  if (!oauth2) {
    throw new Error('Google Identity Services OAuth2 client failed to initialize.');
  }

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
      callback: (response) => {
        if (settled) return;
        settled = true;
        if (response.error || !response.access_token) {
          reject(
            new Error(
              response.error_description ||
                response.error ||
                'Google Drive authorization did not return an access token.',
            ),
          );
          return;
        }
        const expiresInSec = typeof response.expires_in === 'number' ? response.expires_in : 3600;
        cachedTokenState = {
          token: response.access_token,
          clientId,
          expiresAtMs: Date.now() + expiresInSec * 1000,
        };
        resolve(response.access_token);
      },
      error_callback: (err) => {
        if (settled) return;
        settled = true;
        reject(
          new Error(err.message || err.type || 'Google Drive sign-in was cancelled or blocked.'),
        );
      },
    });
    tokenClient.requestAccessToken({ prompt: cachedTokenState ? '' : 'consent' });
  });
}

declare global {
  interface Window {
    __teGoogleDriveMock?: GoogleDriveMockHook;
  }
}
