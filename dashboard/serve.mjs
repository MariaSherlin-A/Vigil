// Serve the static build (out/) on http://localhost:3217 the way GitHub Pages serves it: gzip for text,
// Cache-Control max-age=600 (HTML: no-cache, so a rebuild shows at once). No dependencies.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve('out');
const PORT = Number(process.env.PORT ?? 3217);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.woff2': 'font/woff2',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.yaml': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };

http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = path.join(ROOT, p);
  if (!f.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { f = path.join(ROOT, '404.html'); res.statusCode = 404; }
  const type = TYPES[path.extname(f)] ?? 'application/octet-stream';
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', type.startsWith('text/html') ? 'no-cache' : 'max-age=600');
  if (/text|javascript|json|svg|xml/.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
    res.setHeader('Content-Encoding', 'gzip');
    fs.createReadStream(f).pipe(zlib.createGzip()).pipe(res);
  } else {
    fs.createReadStream(f).pipe(res);
  }
}).listen(PORT, () => console.log(`Vigil site: http://localhost:${PORT}`));
