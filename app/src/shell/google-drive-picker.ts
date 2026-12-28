// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Google Picker API (`gapi` picker) integration for selecting `.kmy` / `.xml` ledgers
 * and target upload folders across personal **My Drive** and **Shared Drives** using
 * separate tabs (`setEnableDrives(false)` vs. `setEnableDrives(true)`), numeric `appId`
 * binding for `drive.file`, optional `developerKey`, and deterministic test mocks.
 */

import type { GoogleDriveFileRef } from '@twinentry/state';
import {
  deriveGoogleAppIdFromClientId,
  getGoogleDriveApiKey,
  getGoogleDriveClientId,
  getGoogleDriveMock,
  requestGoogleDriveAccessToken,
  type GoogleDriveFolderRef,
  type GoogleDriveMockHook,
} from '../state/google-drive-auth.js';

const GAPI_SCRIPT_URL = 'https://apis.google.com/js/api.js';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

/** Options accepted by {@link pickGoogleDriveFile} and {@link pickGoogleDriveFolder}. */
export interface PickGoogleDriveFileOptions {
  readonly accessToken?: string;
  readonly clientId?: string;
  readonly apiKey?: string;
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
  setSelectFolderEnabled?(enabled: boolean): GoogleDocsViewInstance;
  setMimeTypes?(mimeTypes: string): GoogleDocsViewInstance;
  setLabel?(label: string): GoogleDocsViewInstance;
}

interface GooglePickerInstance {
  setVisible(visible: boolean): void;
}

interface GooglePickerBuilderInstance {
  addView(view: GoogleDocsViewInstance): GooglePickerBuilderInstance;
  setOAuthToken(token: string): GooglePickerBuilderInstance;
  setAppId?(appId: string): GooglePickerBuilderInstance;
  setDeveloperKey?(developerKey: string): GooglePickerBuilderInstance;
  setOrigin?(origin: string): GooglePickerBuilderInstance;
  setTitle(title: string): GooglePickerBuilderInstance;
  enableFeature(feature: unknown): GooglePickerBuilderInstance;
  setCallback(callback: (data: PickerResponseData) => void): GooglePickerBuilderInstance;
  build(): GooglePickerInstance;
}

interface GooglePickerNamespace {
  readonly DocsView: new (viewId?: unknown) => GoogleDocsViewInstance;
  readonly PickerBuilder: new () => GooglePickerBuilderInstance;
  readonly ViewId?: {
    readonly DOCS?: unknown;
    readonly FOLDERS?: unknown;
  };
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

function createDriveViews(
  googlePicker: GooglePickerNamespace,
  mode: 'file' | 'folder',
): readonly [GoogleDocsViewInstance, GoogleDocsViewInstance] {
  const viewId = mode === 'folder' ? googlePicker.ViewId?.FOLDERS : googlePicker.ViewId?.DOCS;

  const configure = (view: GoogleDocsViewInstance, label: string, enableDrives: boolean) => {
    view.setIncludeFolders(true).setEnableDrives(enableDrives);
    view.setLabel?.(label);
    if (mode === 'folder') {
      view.setSelectFolderEnabled?.(true);
      view.setMimeTypes?.(DRIVE_FOLDER_MIME);
    }
    return view;
  };

  // Keep My Drive (enableDrives=false) first so personal Google accounts without Shared Drives
  // land on their own files instead of an empty Shared Drives tab ("No documents").
  const myDriveView = configure(new googlePicker.DocsView(viewId), 'My Drive', false);
  const sharedDrivesView = configure(new googlePicker.DocsView(viewId), 'Shared drives', true);
  return [myDriveView, sharedDrivesView];
}

function buildConfiguredPicker(
  googlePicker: GooglePickerNamespace,
  accessToken: string,
  title: string,
  mode: 'file' | 'folder',
  options: PickGoogleDriveFileOptions,
  onCallback: (data: PickerResponseData) => void,
): GooglePickerInstance {
  const [myDriveView, sharedDrivesView] = createDriveViews(googlePicker, mode);
  const builder = new googlePicker.PickerBuilder()
    .addView(myDriveView)
    .addView(sharedDrivesView)
    .setOAuthToken(accessToken)
    .setTitle(title);

  const clientId = (options.clientId ?? getGoogleDriveClientId()).trim();
  const appId = deriveGoogleAppIdFromClientId(clientId);
  if (appId) {
    builder.setAppId?.(appId);
  }

  const apiKey = (options.apiKey ?? getGoogleDriveApiKey()).trim();
  if (apiKey) {
    builder.setDeveloperKey?.(apiKey);
  }

  if (typeof window !== 'undefined' && window.location?.origin) {
    builder.setOrigin?.(window.location.origin);
  }

  if (googlePicker.Feature?.SUPPORT_DRIVES !== undefined) {
    builder.enableFeature(googlePicker.Feature.SUPPORT_DRIVES);
  }

  builder.setCallback(onCallback);
  return builder.build();
}

/**
 * Opens Google Picker with separate **My Drive** and **Shared drives** tabs to select an
 * existing `.kmy`/`.xml` file, returning `null` if cancelled.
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

  const accessToken =
    options.accessToken ??
    (await requestGoogleDriveAccessToken({ mock, clientId: options.clientId }));
  const googlePicker = await ensureGooglePickerLoaded();

  return new Promise<GoogleDriveFileRef | null>((resolve) => {
    const picker = buildConfiguredPicker(
      googlePicker,
      accessToken,
      'Open KMyMoney (.kmy / .xml) Ledger from Google Drive',
      'file',
      options,
      (data) => {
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
      },
    );
    picker.setVisible(true);
  });
}

/**
 * Opens Google Picker in folder-selection mode across **My Drive** and **Shared drives** to
 * pick a destination folder for uploading a `.kmy` ledger, returning `null` if cancelled.
 */
export async function pickGoogleDriveFolder(
  options: PickGoogleDriveFileOptions = {},
): Promise<GoogleDriveFolderRef | null> {
  const mock = options.mock === undefined ? getGoogleDriveMock() : options.mock;
  if (mock?.pickFolder) {
    if (!options.accessToken && (mock.getAccessToken || getGoogleDriveClientId())) {
      await requestGoogleDriveAccessToken({ mock });
    }
    return await mock.pickFolder();
  }

  const accessToken =
    options.accessToken ??
    (await requestGoogleDriveAccessToken({ mock, clientId: options.clientId }));
  const googlePicker = await ensureGooglePickerLoaded();

  return new Promise<GoogleDriveFolderRef | null>((resolve) => {
    const picker = buildConfiguredPicker(
      googlePicker,
      accessToken,
      'Choose Google Drive Folder for Ledger',
      'folder',
      options,
      (data) => {
        if (data.action === googlePicker.Action.PICKED) {
          const doc = data.docs?.[0];
          if (!doc?.id) {
            resolve(null);
            return;
          }
          resolve({
            folderId: doc.id,
            folderName: doc.name || 'Google Drive Folder',
            ...(doc.driveId ? { driveId: doc.driveId } : {}),
          });
          return;
        }
        if (data.action === googlePicker.Action.CANCEL) {
          resolve(null);
        }
      },
    );
    picker.setVisible(true);
  });
}
