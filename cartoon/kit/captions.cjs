// node captions.cjs frames|sheet <folder with plan.json>: puts the words on the pictures with a headless browser.
const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');

(async () => {
  const [what, dir, out, across] = [process.argv[2], path.resolve(process.argv[3]), process.argv[4], Number(process.argv[5]) || 6];
  const plan = JSON.parse(fs.readFileSync(path.join(dir, 'plan.json')));
  const kit = path.resolve(__dirname, '..');
  const srv = http.createServer((q, r) => {
    const p = decodeURIComponent(q.url.split('?')[0]);
    const file = p.startsWith('/kit/') ? path.join(kit, path.normalize(p)) : path.join(dir, path.normalize(p));
    fs.readFile(file, (e, b) => { r.writeHead(e ? 404 : 200, p.endsWith('.html') ? { 'content-type': 'text/html' } : {}); r.end(b || ''); });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${srv.address().port}/kit/captions.html`;
  const b = await chromium.launch();
  const open = async () => { const p = await b.newPage(); await p.goto(url); await p.evaluate((d) => window.boot(d), plan); return p; };
  if (what === 'sheet') {
    const list = JSON.parse(fs.readFileSync(path.join(dir, 'sheet.json')));
    const p = await open();
    fs.writeFileSync(out, Buffer.from(await p.evaluate(([l, a]) => window.sheet(l, a), [list, across]), 'base64'));
  } else {
    fs.rmSync(path.join(dir, 'done'), { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'done'));
    let n = 0;
    await Promise.all([0, 1, 2].map(async () => {
      const p = await open();
      while (n < plan.frames) {
        const i = n++, name = String(i).padStart(4, '0');
        fs.writeFileSync(path.join(dir, 'done', `${name}.jpg`), Buffer.from(await p.evaluate(([u, t]) => window.frame(u, t), [`/frames/${name}.png`, i / plan.fps]), 'base64'));
      }
    }));
  }
  await b.close();
  srv.close();
})().catch((e) => { console.error(e); process.exit(1); });
