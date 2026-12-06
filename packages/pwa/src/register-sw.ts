// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Service Worker registration, update detection, and reload-prompt coordination helpers. */

export interface ServiceWorkerLike {
  readonly state: string;
  postMessage(message: unknown): void;
  addEventListener?(type: string, listener: () => void): void;
}

export interface ServiceWorkerRegistrationLike {
  readonly waiting?: ServiceWorkerLike | null;
  readonly installing?: ServiceWorkerLike | null;
  addEventListener?(type: string, listener: () => void): void;
}

export interface ServiceWorkerContainerLike {
  readonly controller?: unknown;
  register(
    scriptURL: string,
    options?: { scope?: string; type?: 'classic' | 'module' },
  ): Promise<ServiceWorkerRegistrationLike | unknown>;
}

export interface RegisterServiceWorkerOptions {
  readonly baseUrl?: string;
  readonly scriptUrl?: string;
  readonly scope?: string;
  readonly onUpdateWaiting?: (waitingWorker: ServiceWorkerLike) => void;
}

export interface ResolvedServiceWorkerPaths {
  readonly scriptUrl: string;
  readonly scope: string;
}

export function resolveServiceWorkerPaths(baseUrl: string = './'): ResolvedServiceWorkerPaths {
  const trimmed = baseUrl.trim();
  const normalizedScope = !trimmed ? './' : trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
  return {
    scriptUrl: `${normalizedScope}sw.js`,
    scope: normalizedScope,
  };
}

export {
  getWindowControlsOverlaySnapshot,
  observeWindowControlsOverlay,
  type MediaQueryListLike,
  type TitlebarAreaRectLike,
  type WcoEnvironmentLike,
  type WindowControlsOverlayLike,
  type WindowControlsOverlaySnapshot,
} from './wco.js';

export async function registerOfflineServiceWorker(
  swContainer: ServiceWorkerContainerLike | undefined = typeof navigator !== 'undefined'
    ? navigator.serviceWorker
    : undefined,
  scriptUrlOrOptions: string | RegisterServiceWorkerOptions = '/sw.js',
  scopeArg: string = '/',
): Promise<boolean> {
  if (!swContainer || typeof swContainer.register !== 'function') {
    return false;
  }
  const options: RegisterServiceWorkerOptions =
    typeof scriptUrlOrOptions === 'string'
      ? { scriptUrl: scriptUrlOrOptions, scope: scopeArg }
      : scriptUrlOrOptions;
  const resolvedBase =
    options.baseUrl !== undefined ? resolveServiceWorkerPaths(options.baseUrl) : undefined;
  const scriptUrl = options.scriptUrl ?? resolvedBase?.scriptUrl ?? '/sw.js';
  const scope = options.scope ?? resolvedBase?.scope ?? '/';

  try {
    const rawReg = await swContainer.register(scriptUrl, { scope });
    if (options.onUpdateWaiting && rawReg && typeof rawReg === 'object') {
      const reg = rawReg as ServiceWorkerRegistrationLike;
      if (reg.waiting) {
        options.onUpdateWaiting(reg.waiting);
      }
      reg.addEventListener?.('updatefound', () => {
        const installing = reg.installing;
        installing?.addEventListener?.('statechange', () => {
          if (installing.state === 'installed' && swContainer.controller) {
            options.onUpdateWaiting?.(installing);
          }
        });
      });
    }
    return true;
  } catch {
    return false;
  }
}
