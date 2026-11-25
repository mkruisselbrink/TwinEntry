// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

try {
  const pref =
    localStorage.getItem('te:color-scheme') ?? localStorage.getItem('color-scheme');
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.content = pref === 'light' || pref === 'dark' ? pref : 'light dark';
  }
} catch {}
