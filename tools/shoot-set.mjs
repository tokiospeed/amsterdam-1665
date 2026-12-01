#!/usr/bin/env node
/* ------------------------------------------------------------------ *
 * Multi-view screenshot harness.
 *
 *   node tools/shoot-set.mjs [--w 1600] [--h 1000] [--wait 2500]
 *
 * Captures a fixed set of views in one Chromium session, which is far
 * faster than launching a browser per shot.
 * ------------------------------------------------------------------ */

import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = '/Applications/Chromium.app/Contents/MacOS/Chromium';
const OUT = '/private/var/folders/cc/885c3sg54797tks4m7cdnqc40000gn/T/opencode/shots';
const PROFILE = '/private/var/folders/cc/885c3sg54797tks4m7cdnqc40000gn/T/opencode/chrome-profile-set';

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const W = Number(opt('w', 1600));
const H = Number(opt('h', 1000));
const WAIT = Number(opt('wait', 2600));
const ONLY = opt('only', '');

const VIEWS = [
  ['overview', '?intro=0'],
  ['canal', '?intro=0&at=-330,-60,2.6'],
  ['houses', '?intro=0&at=-300,0,6'],
  ['dam', '?intro=0&view=dam'],
  ['harbour', '?intro=0&view=harbour'],
  ['oldcity', '?intro=0&view=oldcity'],
  ['jordaan', '?intro=0&view=jordaan'],
  ['churches', '?intro=0&view=churches'],
  ['voc', '?intro=0&view=voc'],
  ['zaan', '?intro=0&view=zaan'],
  ['polders', '?intro=0&view=polders'],
  ['haarlem', '?intro=0&view=haarlem'],
  ['golden', '?intro=0&view=dam&light=golden'],
  ['rain', '?intro=0&view=canal&weather=rain'],
  ['fog', '?intro=0&view=polders&weather=fog'],
  ['mobile', '?intro=0&view=dam'],
];

const views = ONLY
  ? VIEWS.filter(([n]) => n === ONLY)
  : VIEWS;

mkdirSync(OUT, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });
mkdirSync(PROFILE, { recursive: true });

const port = 9600 + Math.floor(Math.random() * 300);
const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--force-device-scale-factor=1',
  `--user-data-dir=${PROFILE}`,
  `--remote-debugging-port=${port}`,
  `--window-size=${W},${H}`,
  'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

let stderr = '';
chrome.stderr.on('data', (d) => {
  stderr += d.toString();
});

async function findTarget() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error(`Chromium did not expose a debugging target.\n${stderr.slice(-2000)}`);
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`timeout: ${method}`));
        }
      }, 30000);
    });
  }
}

const target = await findTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', rej, { once: true });
});
const cdp = new CDP(ws);

await cdp.send('Page.enable');
await cdp.send('Runtime.enable');
await cdp.send('Log.enable');
await cdp.send('Emulation.setDeviceMetricsOverride', {
  width: W,
  height: H,
  deviceScaleFactor: 1,
  mobile: false,
});

const problems = [];
cdp.ws.addEventListener('message', () => {});

for (const [name, query] of views) {
  const isMobile = name === 'mobile';
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: isMobile ? 390 : W,
    height: isMobile ? 844 : H,
    deviceScaleFactor: 1,
    mobile: isMobile,
  });

  await cdp.send('Page.navigate', { url: `http://localhost:5173/${query}` });

  const deadline = Date.now() + WAIT + 9000;
  let ready = false;
  while (Date.now() < deadline) {
    try {
      const r = await cdp.send('Runtime.evaluate', {
        expression: "!!document.querySelector('.loader.done')",
        returnByValue: true,
      });
      if (r.result?.value === true) {
        ready = true;
        break;
      }
    } catch {
      /* page still navigating */
    }
    await sleep(120);
  }
  await sleep(Math.max(500, WAIT - 1500));

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(shot.data, 'base64'));
  console.log(`WROTE ${name}.png${ready ? '' : ' (WORLD NOT READY)'}`);
}

for (const e of cdp.events) {
  if (e.method === 'Runtime.exceptionThrown') {
    const d = e.params.exceptionDetails;
    problems.push(`EXCEPTION ${d.text} ${d.exception?.description ?? ''}`);
  } else if (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') {
    const en = e.params.entry;
    problems.push(`ERROR ${en.text}`);
  }
}
const filtered = problems.filter(
  (t) => !/favicon|fonts\.googleapis|fonts\.gstatic|Download the React|404 \(Not Found\)/i.test(t),
);
if (filtered.length) {
  console.log('--- page problems ---');
  for (const p of filtered.slice(0, 20)) console.log(p);
} else {
  console.log('no page errors');
}

ws.close();
chrome.kill('SIGKILL');
await sleep(150);
process.exit(0);
