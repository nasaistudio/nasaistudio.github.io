// Renders studio/diner/index.html frame-by-frame to PNGs, then encodes an MP4.
// Usage: node render.cjs <outDir> [frameList e.g. "0,45,90"]
// Set THREE_DIR to a local three@0.170.0 package to render without the CDN.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');

const ROOT = process.env.ROOT ? path.resolve(process.env.ROOT) : __dirname, OUT = path.resolve(process.argv[2] || path.join(ROOT, 'frames'));
const FPS = 30, DUR = +(process.env.DUR || 5), PAGE = process.env.PAGE || 'index.html';
const [VW, VH] = (process.env.SIZE || '1920x1080').split('x').map(Number);
const list = process.argv[3] ? process.argv[3].split(',').map(Number) : [...Array(FPS * DUR).keys()];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = http.createServer((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': 'text/html' }); fs.createReadStream(f).pipe(r);
  }).listen(0);
  const port = srv.address().port;
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: VW, height: VH } });
  page.on('pageerror', e => console.error('pageerror', e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.error('console', m.text()); });
  if (process.env.THREE_DIR) await page.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', r => {
    const p = new URL(r.request().url()).pathname.replace('/npm/three@0.170.0/', '');
    r.fulfill({ path: path.join(process.env.THREE_DIR, p), contentType: 'application/javascript', headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto(`http://127.0.0.1:${port}/${PAGE}?render${process.env.CAM ? '&cam=' + process.env.CAM : ''}`);
  await page.waitForFunction(() => window.ready, null, { timeout: 120000 });
  for (const i of list) {
    const t0 = Date.now();
    const url = await page.evaluate(t => window.renderAt(t), i / FPS);
    fs.writeFileSync(path.join(OUT, `f${String(i).padStart(4, '0')}.png`), Buffer.from(url.split(',')[1], 'base64'));
    console.log(`frame ${i} ${Date.now() - t0}ms`);
  }
  await browser.close(); srv.close();
  if (!process.argv[3]) {
    const mp4 = path.join(ROOT, process.env.MP4 || 'diner-short.mp4');
    execFileSync('ffmpeg', ['-y', '-framerate', String(FPS), '-i', path.join(OUT, 'f%04d.png'), '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4], { stdio: 'inherit' });
    console.log('wrote', mp4);
  }
})();
