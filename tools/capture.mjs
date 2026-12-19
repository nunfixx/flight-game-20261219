// Screenshot capture helper: serves game/ locally, renders each staged
// scene from shots.json in headless Chromium at 1280x820 and writes JPEGs
// (<=256 KB) into screenshots/. Requires a Chromium binary; set CHROME_BIN
// or let it probe the usual cache locations. JPEG conversion shells out to
// python3 + PIL when available, else keeps the PNG beside the target name.
//
// Usage: node tools/capture.mjs

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const entry = join(here, '..');
const shots = JSON.parse(readFileSync(join(entry, 'shots.json'), 'utf8'));

function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const roots = [
    join(homedir(), '.cache/ms-playwright'),
    join(homedir(), '.cache/puppeteer'),
  ];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    const stack = [root];
    while (stack.length) {
      const dir = stack.pop();
      for (const name of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, name.name);
        if (name.isDirectory()) stack.push(path);
        else if (name.name === 'chrome-headless-shell' || name.name === 'chrome') return path;
      }
    }
  }
  return 'chromium';
}

const chrome = findChrome();
const port = 18099;
const server = spawn('node', ['serve.ts'], {
  cwd: entry,
  env: { ...process.env, PORT: String(port) },
  stdio: 'ignore',
});

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(`http://localhost:${port}/`);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('serve.ts did not come up');
}

try {
  await waitForServer();
  for (const shot of shots) {
    const png = join(entry, 'screenshots', shot.name.replace(/\.jpg$/, '.png'));
    const url = `http://localhost:${port}/${shot.query}`;
    const res = spawnSync(chrome, [
      '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
      '--window-size=1280,820', '--virtual-time-budget=6000',
      `--screenshot=${png}`, url,
    ], { stdio: 'pipe' });
    if (!existsSync(png)) {
      throw new Error(`capture failed for ${shot.name}: ${res.stderr?.toString().slice(-400)}`);
    }
    const jpg = join(entry, 'screenshots', shot.name);
    const conv = spawnSync('python3', ['-c', `
from PIL import Image
import os, sys
im = Image.open(sys.argv[1]).convert('RGB')
for q in (86, 80, 74, 68, 60):
    im.save(sys.argv[2], quality=q, optimize=True)
    if os.path.getsize(sys.argv[2]) <= 262144:
        break
print(sys.argv[2], im.size, os.path.getsize(sys.argv[2]))
`, png, jpg], { stdio: 'inherit' });
    if (conv.status !== 0) console.log(`kept PNG for ${shot.name} (no PIL)`);
  }
} finally {
  server.kill();
}
