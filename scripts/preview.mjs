// SPDX-FileCopyrightText: Copyright (c) 2026 MissionHub Open Source Community
// SPDX-License-Identifier: MIT

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { buildSite, REPO_ROOT } from './build.mjs';

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const BASE_PATH = '/website';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const result = buildSite({ repoRoot: REPO_ROOT });
const distDir = result.outDir;

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  let pathname = decodeURIComponent(reqUrl.pathname);

  if (pathname === '/') {
    res.writeHead(302, { Location: `${BASE_PATH}/` });
    res.end();
    return;
  }

  if (pathname === BASE_PATH) {
    res.writeHead(302, { Location: `${BASE_PATH}/` });
    res.end();
    return;
  }

  if (pathname.startsWith(`${BASE_PATH}/`)) {
    pathname = pathname.slice(BASE_PATH.length);
  }

  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(distDir, safePath);

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    if (!reqUrl.pathname.endsWith('/')) {
      res.writeHead(302, { Location: `${reqUrl.pathname}/${reqUrl.search}` });
      res.end();
      return;
    }
    filePath = path.join(filePath, 'index.html');
  }

  if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, HOST, () => {
  console.log(`Preview server running at http://${HOST}:${PORT}${BASE_PATH}/`);
});
