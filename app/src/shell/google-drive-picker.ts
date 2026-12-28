// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Google Picker API (`gapi` picker) integration for selecting `.kmy` / `.xml` ledgers
 * across personal My Drive and Shared Drives (`DocsView().setIncludeFolders(true).setEnableDrives(true)`),
 * with deterministic `window.__teGoogleDriveMock.pickFile` test support.
 */

import type { GoogleDriveFileRef } from '@twinentry/state';
import {
  getGoogleDriveClientId,
  getGoogleDriveMock,
  requestGoogleDriveAccessToken,
  type GoogleDriveMockHook,
} from '../state/google-drive-auth.js';

const GAPI_SCRIPT_URL = 'https://apis.google.com/js/api.js';

/** Options accepted by {@link pickGoogleDriveFile}. */
export interface PickGoogleDriveFileOptions {
  readonly accessToken?: string;
  readonly mock?: GoogleDriveMockHook | null;
}

interface PickerDocRecord {
  readonly id?: string;
  readonly name?: string;
  readonly parentId?: string;
  readonly driveId?: string;
}

interface PickerResponseData {
  readonly action?: string;
  readonly docs?: readonly PickerDocRecord[];
}

interface GoogleDocsViewInstance {
  setIncludeFolders(include: boolean): GoogleDocsViewInstance;
  setEnableDrives(enable: boolean): GoogleDocsViewInstance;
}

interface GooglePickerInstance {
  setVisible(visible: boolean): void;
}

interface GooglePickerBuilderInstance {
  addView(view: GoogleDocsViewInstance): GooglePickerBuilderInstance;
  setOAuthToken(token: string): GooglePickerBuilderInstance;
  setTitle(title: string): GooglePickerBuilderInstance;
  enableFeature(feature: unknown): GooglePickerBuilderInstance;
  setCallback(callback: (data: PickerResponseData) => void): GooglePickerBuilderInstance;
  build(): GooglePickerInstance;
}

interface GooglePickerNamespace {
  readonly DocsView: new () => GoogleDocsViewInstance;
  readonly PickerBuilder: new () => GooglePickerBuilderInstance;
  readonly Action: {
    readonly PICKED: string;
    readonly CANCEL: string;
  };
  readonly Feature?: {
    readonly SUPPORT_DRIVES?: unknown;
  };
}

interface GapiGlobal {
  load(
    apiName: string,
    options: {
      readonly callback: () => void;
      readonly onerror?: () => void;
    },
  ): void;
}

let gapiScriptPromise: Promise<void> | null = null;
let pickerModulePromise: Promise<void> | null = null;

function getGooglePickerNamespace(): GooglePickerNamespace | null {
  const g = (globalThis as { readonly google?: { readonly picker?: GooglePickerNamespace } })
    .google;
  return g?.picker ?? null;
}

function getGapiGlobal(): GapiGlobal | null {
  return (globalThis as { readonly gapi?: GapiGlobal }).gapi ?? null;
}

function ensureGapiLoaded(): Promise<void> {
  if (getGapiGlobal()) {
    return Promise.resolve();
  }
  if (typeof document === 'undefined') {
    return Promise.reject(new Error('Google Picker requires a browser document environment.'));
  }
  if (gapiScriptPromise) {
    return gapiScriptPromise;
  }

  gapiScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GAPI_SCRIPT_URL}"]`);
    if (existing) {
      if (getGapiGlobal()) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gapiScriptPromise = null;
          reject(new Error('Failed to load Google API client (apis.google.com/js/api.js).'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GAPI_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gapiScriptPromise = null;
      reject(new Error('Failed to load Google API client (apis.google.com/js/api.js).'));
    };
    document.head.appendChild(script);
  });

  return gapiScriptPromise;
}

async function ensureGooglePickerLoaded(): Promise<GooglePickerNamespace> {
  const existing = getGooglePickerNamespace();
  if (existing) return existing;

  await ensureGapiLoaded();
  const gapi = getGapiGlobal();
  if (!gapi) {
    throw new Error('Google API loader (`gapi`) did not initialize.');
  }

  if (!pickerModulePromise) {
    pickerModulePromise = new Promise<void>((resolve, reject) => {
      gapi.load('picker', {
        callback: () => resolve(),
        onerror: () => {
          pickerModulePromise = null;
          reject(new Error('Failed to initialize Google Picker module.'));
        },
      });
    });
  }

  await pickerModulePromise;
  const picker = getGooglePickerNamespace();
  if (!picker) {
    throw new Error('Google Picker API (`google.picker`) is unavailable.');
  }
  return picker;
}

/**
 * Opens Google Picker (including My Drive folders and Shared Drives) to select a `.kmy`/`.xml`
 * file, returning `null` if the user cancels. Uses `window.__teGoogleDriveMock.pickFile` when set.
 */
export async function pickGoogleDriveFile(
  options: PickGoogleDriveFileOptions = {},
): Promise<GoogleDriveFileRef | null> {
  const mock = options.mock === undefined ? getGoogleDriveMock() : options.mock;
  if (mock?.pickFile) {
    if (!options.accessToken && (mock.getAccessToken || getGoogleDriveClientId())) {
      await requestGoogleDriveAccessToken({ mock });
    }
    return await mock.pickFile();
  }

  const accessToken = options.accessToken ?? (await requestGoogleDriveAccessToken({ mock }));
  const googlePicker = await ensureGooglePickerLoaded();

  return new Promise<GoogleDriveFileRef | null>((resolve) => {
    const view = new googlePicker.DocsView().setIncludeFolders(true).setEnableDrives(true);

    const builder = new googlePicker.PickerBuilder()
      .addView(view)
      .setOAuthToken(accessToken)
      .setTitle('Open KMyMoney (.kmy / .xml) Ledger from Google Drive');

    if (googlePicker.Feature?.SUPPORT_DRIVES !== undefined) {
      builder.enableFeature(googlePicker.Feature.SUPPORT_DRIVES);
    }

    builder.setCallback((data) => {
      if (data.action === googlePicker.Action.PICKED) {
        const doc = data.docs?.[0];
        if (!doc?.id) {
          resolve(null);
          return;
        }
        resolve({
          fileId: doc.id,
          fileName: doc.name || 'Ledger.kmy',
          ...(doc.parentId ? { parentFolderId: doc.parentId } : {}),
          ...(doc.driveId ? { driveId: doc.driveId } : {}),
        });
        return;
      }
      if (data.action === googlePicker.Action.CANCEL) {
        resolve(null);
      }
    });

    const picker = builder.build();
    picker.setVisible(true);
  });
}
