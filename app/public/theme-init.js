// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

try {
  const pref = localStorage.getItem('te:color-scheme') ?? localStorage.getItem('color-scheme');
  const valid = pref === 'light' || pref === 'dark' ? pref : 'system';
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.content = valid === 'system' ? 'light dark' : valid;
  }
  const themeMetas = document.querySelectorAll('meta[name="theme-color"]');
  for (const tm of themeMetas) {
    const media = tm.getAttribute('media') || '';
    if (valid === 'light') {
      tm.setAttribute('content', '#f1f5f9');
    } else if (valid === 'dark') {
      tm.setAttribute('content', '#162033');
    } else {
      tm.setAttribute('content', media.includes('dark') ? '#162033' : '#f1f5f9');
    }
  }
} catch {}
