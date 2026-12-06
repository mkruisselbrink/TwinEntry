// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/** Window Controls Overlay (`navigator.windowControlsOverlay`) geometry tracking for installed PWAs. */

export interface TitlebarAreaRectLike {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface WindowControlsOverlayLike {
  readonly visible: boolean;
  getTitlebarAreaRect(): TitlebarAreaRectLike;
  addEventListener(type: 'geometrychange', listener: () => void): void;
  removeEventListener(type: 'geometrychange', listener: () => void): void;
}

export interface MediaQueryListLike {
  readonly matches: boolean;
  addEventListener?(type: 'change', listener: () => void): void;
  removeEventListener?(type: 'change', listener: () => void): void;
}

export interface WcoEnvironmentLike {
  readonly windowControlsOverlay?: WindowControlsOverlayLike;
  readonly matchMedia?: (query: string) => MediaQueryListLike;
  readonly getViewportWidth?: () => number;
  readonly addResizeListener?: (listener: () => void) => void;
  readonly removeResizeListener?: (listener: () => void) => void;
}

export interface WindowControlsOverlaySnapshot {
  readonly visible: boolean;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly insetLeft: number;
  readonly insetRight: number;
}

const INACTIVE_WCO_SNAPSHOT: WindowControlsOverlaySnapshot = {
  visible: false,
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  insetLeft: 0,
  insetRight: 0,
};

interface WindowLikeForWco {
  readonly innerWidth?: number;
  matchMedia?(query: string): MediaQueryListLike;
  addEventListener?(type: 'resize', listener: () => void): void;
  removeEventListener?(type: 'resize', listener: () => void): void;
}

function defaultWcoEnvironment(): WcoEnvironmentLike {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as unknown as { windowControlsOverlay?: WindowControlsOverlayLike })
      : undefined;
  const win = typeof window !== 'undefined' ? (window as unknown as WindowLikeForWco) : undefined;
  return {
    windowControlsOverlay: nav?.windowControlsOverlay,
    matchMedia: win?.matchMedia ? win.matchMedia.bind(win) : undefined,
    getViewportWidth: win ? () => win.innerWidth ?? 0 : undefined,
    addResizeListener: win?.addEventListener
      ? (listener) => win.addEventListener?.('resize', listener)
      : undefined,
    removeResizeListener: win?.removeEventListener
      ? (listener) => win.removeEventListener?.('resize', listener)
      : undefined,
  };
}

export function getWindowControlsOverlaySnapshot(
  env: WcoEnvironmentLike = defaultWcoEnvironment(),
): WindowControlsOverlaySnapshot {
  const wco = env.windowControlsOverlay;
  if (wco) {
    if (!wco.visible) {
      return INACTIVE_WCO_SNAPSHOT;
    }
    const rect = wco.getTitlebarAreaRect();
    const insetLeft = Math.max(0, Math.ceil(rect.x));
    const viewportWidth = env.getViewportWidth?.() ?? 0;
    const insetRight =
      viewportWidth > 0 && rect.width > 0
        ? Math.max(0, Math.ceil(viewportWidth - (rect.x + rect.width)))
        : 0;
    return {
      visible: true,
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: Math.max(0, Math.ceil(rect.height)),
      insetLeft,
      insetRight,
    };
  }

  const mql = env.matchMedia?.('(display-mode: window-controls-overlay)');
  if (mql?.matches) {
    return {
      visible: true,
      x: 0,
      y: 0,
      width: 0,
      height: 40,
      insetLeft: 0,
      insetRight: 0,
    };
  }

  return INACTIVE_WCO_SNAPSHOT;
}

export function observeWindowControlsOverlay(
  onChange: (snapshot: WindowControlsOverlaySnapshot) => void,
  env: WcoEnvironmentLike = defaultWcoEnvironment(),
): () => void {
  let prev = getWindowControlsOverlaySnapshot(env);
  onChange(prev);

  const handleUpdate = () => {
    const next = getWindowControlsOverlaySnapshot(env);
    if (
      next.visible === prev.visible &&
      next.x === prev.x &&
      next.y === prev.y &&
      next.width === prev.width &&
      next.height === prev.height &&
      next.insetLeft === prev.insetLeft &&
      next.insetRight === prev.insetRight
    ) {
      return;
    }
    prev = next;
    onChange(next);
  };

  const wco = env.windowControlsOverlay;
  const mql = env.matchMedia?.('(display-mode: window-controls-overlay)');

  wco?.addEventListener('geometrychange', handleUpdate);
  mql?.addEventListener?.('change', handleUpdate);
  env.addResizeListener?.(handleUpdate);

  return () => {
    wco?.removeEventListener('geometrychange', handleUpdate);
    mql?.removeEventListener?.('change', handleUpdate);
    env.removeResizeListener?.(handleUpdate);
  };
}
