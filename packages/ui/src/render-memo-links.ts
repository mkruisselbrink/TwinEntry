// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Pure Lit template helper rendering transaction memo text with safe, clickable
 * `https://` links derived from `Payee.linkRule`.
 */

import { extractMemoLinkSegments, type Payee } from '@twinentry/core';
import { html, type TemplateResult } from 'lit';

function stopLinkPropagation(e: Event): void {
  e.stopPropagation();
}

/**
 * Renders `memo` with `extractMemoLinkSegments(memo, payee)` so matched regex segments
 * become `<a target="_blank" rel="noopener noreferrer">` links that stop click propagation,
 * while unsafe URLs fall back cleanly to plain text.
 */
export function renderMemoWithPayeeLinks(
  memo: string,
  payee: Payee | undefined,
  linkClass = 'memo-link',
): TemplateResult | string {
  if (!memo) return '';
  const segments = extractMemoLinkSegments(memo, payee);
  if (segments.length === 1 && segments[0].kind === 'text') {
    return segments[0].text;
  }
  return html`${segments.map((seg) =>
    seg.kind === 'link'
      ? html`<a
          class=${linkClass}
          href=${seg.href}
          target="_blank"
          rel="noopener noreferrer"
          @click=${stopLinkPropagation}
          >${seg.text}</a
        >`
      : seg.text,
  )}`;
}
