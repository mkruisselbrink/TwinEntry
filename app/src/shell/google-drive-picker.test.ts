// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it } from 'vitest';
import { deriveGoogleAppIdFromClientId } from '../state/google-drive-auth.js';
import { pickGoogleDriveFile, pickGoogleDriveFolder } from './google-drive-picker.js';

interface RecordedView {
  viewId: unknown;
  includeFolders?: boolean;
  enableDrives?: boolean;
  selectFolderEnabled?: boolean;
  mimeTypes?: string;
  label?: string;
}

interface RecordedPickerState {
  views: RecordedView[];
  oauthToken?: string;
  appId?: string;
  developerKey?: string;
  features: unknown[];
  callback?: (data: { action: string; docs?: Array<Record<string, string>> }) => void;
}

function installFakeGooglePicker(
  onVisible: (state: RecordedPickerState) => void,
): RecordedPickerState {
  const state: RecordedPickerState = { views: [], features: [] };

  class FakeDocsView {
    public readonly record: RecordedView;
    constructor(viewId?: unknown) {
      this.record = { viewId };
    }
    setIncludeFolders(include: boolean) {
      this.record.includeFolders = include;
      return this;
    }
    setEnableDrives(enable: boolean) {
      this.record.enableDrives = enable;
      return this;
    }
    setSelectFolderEnabled(enabled: boolean) {
      this.record.selectFolderEnabled = enabled;
      return this;
    }
    setMimeTypes(mimeTypes: string) {
      this.record.mimeTypes = mimeTypes;
      return this;
    }
    setLabel(label: string) {
      this.record.label = label;
      return this;
    }
  }

  class FakePickerBuilder {
    addView(view: FakeDocsView) {
      state.views.push(view.record);
      return this;
    }
    setOAuthToken(token: string) {
      state.oauthToken = token;
      return this;
    }
    setAppId(appId: string) {
      state.appId = appId;
      return this;
    }
    setDeveloperKey(key: string) {
      state.developerKey = key;
      return this;
    }
    setOrigin() {
      return this;
    }
    setTitle() {
      return this;
    }
    enableFeature(feature: unknown) {
      state.features.push(feature);
      return this;
    }
    setCallback(cb: RecordedPickerState['callback']) {
      state.callback = cb;
      return this;
    }
    build() {
      return {
        setVisible: (visible: boolean) => {
          if (visible) onVisible(state);
        },
      };
    }
  }

  Reflect.set(globalThis, 'google', {
    picker: {
      DocsView: FakeDocsView,
      PickerBuilder: FakePickerBuilder,
      ViewId: { DOCS: 'docs', FOLDERS: 'folders' },
      Action: { PICKED: 'picked', CANCEL: 'cancel' },
      Feature: { SUPPORT_DRIVES: 'support-drives' },
    },
  });

  return state;
}

describe('google-drive-picker configuration', () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'google');
  });

  it('derives numeric Google Cloud Project Number (appId) from OAuth Client ID', () => {
    expect(deriveGoogleAppIdFromClientId('123456789012-abc.apps.googleusercontent.com')).toBe(
      '123456789012',
    );
    expect(deriveGoogleAppIdFromClientId('not-a-numeric-prefix')).toBe('');
    expect(deriveGoogleAppIdFromClientId('')).toBe('');
  });

  it('opens My Drive first (enableDrives=false), Shared drives second, and binds appId + developerKey', async () => {
    const state = installFakeGooglePicker((s) => {
      s.callback?.({
        action: 'picked',
        docs: [{ id: 'file-1', name: 'Finances.kmy', parentId: 'folder-1' }],
      });
    });

    const picked = await pickGoogleDriveFile({
      accessToken: 'tok-123',
      clientId: '9876543210-xyz.apps.googleusercontent.com',
      apiKey: 'AIzaSyFakeKey',
      mock: null,
    });

    expect(picked).toEqual({
      fileId: 'file-1',
      fileName: 'Finances.kmy',
      parentFolderId: 'folder-1',
    });
    expect(state.appId).toBe('9876543210');
    expect(state.developerKey).toBe('AIzaSyFakeKey');
    expect(state.features).toContain('support-drives');
    expect(state.views).toEqual([
      { viewId: 'docs', includeFolders: true, enableDrives: false, label: 'My Drive' },
      { viewId: 'docs', includeFolders: true, enableDrives: true, label: 'Shared drives' },
    ]);
  });

  it('configures folder-selection views with ViewId.FOLDERS and folder MIME type', async () => {
    const state = installFakeGooglePicker((s) => {
      s.callback?.({
        action: 'picked',
        docs: [{ id: 'folder-99', name: 'Accounting', driveId: 'drive-42' }],
      });
    });

    const folder = await pickGoogleDriveFolder({
      accessToken: 'tok-456',
      clientId: '9876543210-xyz.apps.googleusercontent.com',
      mock: null,
    });

    expect(folder).toEqual({
      folderId: 'folder-99',
      folderName: 'Accounting',
      driveId: 'drive-42',
    });
    expect(state.views).toEqual([
      {
        viewId: 'folders',
        includeFolders: true,
        enableDrives: false,
        selectFolderEnabled: true,
        mimeTypes: 'application/vnd.google-apps.folder',
        label: 'My Drive',
      },
      {
        viewId: 'folders',
        includeFolders: true,
        enableDrives: true,
        selectFolderEnabled: true,
        mimeTypes: 'application/vnd.google-apps.folder',
        label: 'Shared drives',
      },
    ]);
  });
});
