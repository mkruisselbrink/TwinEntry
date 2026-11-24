// Copyright (C) 2026 TwinEntry Contributors
// SPDX-License-Identifier: GPL-3.0-or-later

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SW_RUNTIME_PATH = new URL('./sw-runtime.js', import.meta.url);

export function computeAssetDigest(entries) {
  const hash = createHash('sha256');
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of sorted) {
    hash.update(entry.name);
    hash.update('\0');
    if (typeof entry.content === 'string') {
      hash.update(entry.content, 'utf8');
    } else {
      hash.update(entry.content);
    }
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 12);
}

export function computeShortHash(items) {
  return computeAssetDigest(items.map((name) => ({ name, content: name })));
}

export function buildServiceWorkerScript(cachePrefix, cacheName, precacheUrls) {
  const rawRuntime = fs.readFileSync(SW_RUNTIME_PATH, 'utf8');
  const inlineRuntime = rawRuntime.replace(/^export\s+(async\s+)?function\s+/gm, '$1function ');
  return `// Auto-generated TwinEntry Offline Service Worker (from @twinentry/pwa/sw)
(() => {
${inlineRuntime}
attachServiceWorkerListeners(self, {
  cachePrefix: ${JSON.stringify(cachePrefix)},
  cacheName: ${JSON.stringify(cacheName)},
  precacheUrls: ${JSON.stringify(precacheUrls)},
});
})();
`;
}

const DEFAULT_STATIC_PATHS = ['/index.html', '/manifest.webmanifest', '/icons/icon.svg'];

export function twinEntryPwaPlugin(options) {
  const { cachePrefix, cacheVersion = 'v1', staticPaths = DEFAULT_STATIC_PATHS } = options;
  const devPrecache = ['/', ...staticPaths];
  const devCacheName = `${cachePrefix}${cacheVersion}-dev`;
  let publicDir = '';

  function handleSwRequest(req, res, next) {
    const reqUrl = req && req.url;
    if (reqUrl && reqUrl.split('?')[0] === '/sw.js') {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.end(buildServiceWorkerScript(cachePrefix, devCacheName, devPrecache));
      return;
    }
    next();
  }

  return {
    name: 'twinentry-offline-sw-plugin',
    configResolved(config) {
      publicDir = config.publicDir || '';
    },
    configureServer(server) {
      server.middlewares.use(handleSwRequest);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleSwRequest);
    },
    generateBundle(_outputOptions, bundle) {
      const urls = new Set(['./']);
      const digestEntries = [];
      const seenNames = new Set();

      for (const p of staticPaths) {
        const cleanRel = p.replace(/^\/+/, '');
        urls.add(p.startsWith('/') ? `.${p}` : p);
        if (publicDir && cleanRel && !bundle[cleanRel]) {
          const candidatePath = path.join(publicDir, cleanRel);
          if (fs.existsSync(candidatePath) && fs.statSync(candidatePath).isFile()) {
            digestEntries.push({
              name: cleanRel,
              content: fs.readFileSync(candidatePath),
            });
            seenNames.add(cleanRel);
          }
        }
      }

      const sortedFiles = Object.keys(bundle).sort();
      for (const fileName of sortedFiles) {
        if (fileName.endsWith('.map')) continue;
        urls.add(`./${fileName}`);
        const item = bundle[fileName];
        const content =
          item.type === 'chunk' ? item.code : item.source ?? fileName;
        if (!seenNames.has(fileName)) {
          digestEntries.push({ name: fileName, content });
          seenNames.add(fileName);
        }
      }

      const digest = computeAssetDigest(digestEntries);
      const cacheName = `${cachePrefix}${cacheVersion}-${digest}`;
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: buildServiceWorkerScript(cachePrefix, cacheName, Array.from(urls)),
      });
    },
  };
}
