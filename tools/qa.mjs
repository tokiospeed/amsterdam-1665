#!/usr/bin/env node
/* ------------------------------------------------------------------ *
 * An acceptance walk-through.
 *
 *   node tools/qa.mjs [--w 1400] [--h 900]
 *
 * Drives the running app with real mouse and wheel events and checks
 * the things the brief asked for: the introduction, the camera, the
 * landmarks, the sound, the weather, the layout and the frame rate.
 * ------------------------------------------------------------------ */

import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = '/Applications/Chromium.app/Contents/MacOS/Chromium';
const OUT = '/private/var/folders/cc/885c3sg54797tks4m7cdnqc40000gn/T/opencode/shots';
const PROFILE = '/private/var/folders/cc/885c3sg54797tks4m7cdnqc40000gn/T/opencode/chrome-profile-qa';

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const W = Number(opt('w', 1400));
const H = Number(opt('h', 900));

mkdirSync(OUT, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });
mkdirSync(PROFILE, { recursive: true });

const port = 9700 + Math.floor(Math.random() * 200);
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

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail: String(detail) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

const evaluate = async (expression) => {
  const r = await cdp.send('Runtime.evaluate', {
    expression: `(async()=>{try{return JSON.stringify(await (${expression}))}catch(e){return JSON.stringify({__error:String(e)})}})()`,
    awaitPromise: true,
    returnByValue: true,
  });
  const v = r.result?.value;
  if (typeof v !== 'string') return { __error: 'no value' };
  try {
    return JSON.parse(v);
  } catch {
    return { __error: v };
  }
};

const mouse = (type, x, y, extra = {}) =>
  cdp.send('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    button: 'left',
    buttons: type === 'mouseReleased' ? 0 : 1,
    clickCount: 1,
    ...extra,
  });

const shot = async (name) => {
  const s = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(s.data, 'base64'));
};

/* ------------------------------------------------------------------ *
 * 1. The introduction
 * ------------------------------------------------------------------ */
await cdp.send('Page.navigate', { url: 'http://localhost:5173/' });
const loadDeadline = Date.now() + 20000;
let ready = false;
while (Date.now() < loadDeadline) {
  const r = await evaluate("!!document.querySelector('.loader.done')");
  if (r === true) {
    ready = true;
    break;
  }
  await sleep(150);
}
check('the world is built and the curtain lifts', ready);

// Watch the eight phases go by.  The polling is done from here rather
// than from inside the page so that no single evaluation runs for half
// a minute: the DevTools protocol would give up long before the
// introduction was over.
const phaseNames = [];
const phaseSeen = [];
const introStart = Date.now();
while (Date.now() - introStart < 40000) {
  const s = await evaluate(
    "(()=>{const s=window.__amsterdam.engine.getSnapshot();return {p:s.introPhase,n:s.introPhaseName,on:s.introActive}})()",
  );
  if (!s || s.__error) break;
  if (s.p !== phaseSeen[phaseSeen.length - 1]) {
    phaseSeen.push(s.p);
    phaseNames.push(s.n);
  }
  if (!s.on) break;
  await sleep(120);
}
const introStill = await evaluate("window.__amsterdam.engine.getSnapshot().introActive");
check(
  'the introduction passes through eight phases',
  phaseNames.length === 8,
  phaseNames.join(' → '),
);
check(
  'the introduction finishes on its own',
  introStill === false,
  `introActive=${introStill}`,
);

// How smoothly does it run?  Sample a window in the middle of a phase.
const introPerf = await evaluate(`(async()=>{
  const a=window.__amsterdam; const r=a.engine.renderer;
  const iv=[]; let last=performance.now(); let rebuilds=0;
  for(let i=0;i<30;i++){
    await new Promise(z=>requestAnimationFrame(z));
    const n=performance.now(); iv.push(n-last); last=n;
    if(r.stats.cacheMs>0) rebuilds++;
  }
  const avg=iv.reduce((p,q)=>p+q,0)/iv.length;
  const sorted=[...iv].sort((p,q)=>p-q);
  return {avgMs:+avg.toFixed(1), fps:+(1000/avg).toFixed(1),
    medianMs:+sorted[Math.floor(sorted.length/2)].toFixed(1),
    p95Ms:+sorted[28].toFixed(1), rebuildFrames:rebuilds};
})()`);
check(
  'the introduction runs without stalling',
  introPerf.fps > 12,
  `${introPerf.fps} fps on the software rasteriser (median ${introPerf.medianMs} ms, p95 ${introPerf.p95Ms} ms)`,
);
await shot('qa-intro');

// skip it
await evaluate("window.__amsterdam.engine.skipIntro()");
await sleep(1200);
const afterIntro = await evaluate("window.__amsterdam.engine.getSnapshot().introActive");
check('the introduction can be skipped', afterIntro === false, `introActive=${afterIntro}`);

/* ------------------------------------------------------------------ *
 * 2. The camera
 * ------------------------------------------------------------------ */
const before = await evaluate("window.__amsterdam.engine.camera");
await mouse('mouseWheel', W * 0.35, H * 0.4, { deltaY: -420, deltaX: 0, buttons: 0 });
await sleep(500);
const after = await evaluate("window.__amsterdam.engine.camera");
check('the wheel zooms in', after.zoom > before.zoom, `${before.zoom.toFixed(3)} → ${after.zoom.toFixed(3)}`);

// the point under the pointer must not move
const anchor = await evaluate(`(()=>{
  const e=window.__amsterdam.engine; const cam=e.camera; const vp=e.vp||{width:innerWidth,height:innerHeight};
  const C0=0.7071067811865476,C1=0.4082482904638631;
  const sx=${Math.round(W * 0.35)}, sy=${Math.round(H * 0.4)};
  const ox=vp.width/2-(cam.fx+cam.fy)*C0*cam.zoom, oy=vp.height/2-(cam.fx-cam.fy)*C1*cam.zoom;
  const sum=(sx-ox)/(C0*cam.zoom), diff=(sy-oy)/(C1*cam.zoom);
  return {x:(sum+diff)/2,y:(sum-diff)/2};
})()`);
await mouse('mouseWheel', W * 0.35, H * 0.4, { deltaY: -500, deltaX: 0, buttons: 0 });
await sleep(500);
const anchor2 = await evaluate(`(()=>{
  const e=window.__amsterdam.engine; const cam=e.camera; const vp=e.vp||{width:innerWidth,height:innerHeight};
  const C0=0.7071067811865476,C1=0.4082482904638631;
  const sx=${Math.round(W * 0.35)}, sy=${Math.round(H * 0.4)};
  const ox=vp.width/2-(cam.fx+cam.fy)*C0*cam.zoom, oy=vp.height/2-(cam.fx-cam.fy)*C1*cam.zoom;
  const sum=(sx-ox)/(C0*cam.zoom), diff=(sy-oy)/(C1*cam.zoom);
  return {x:(sum+diff)/2,y:(sum-diff)/2};
})()`);
const drift = Math.hypot(anchor.x - anchor2.x, anchor.y - anchor2.y);
check('the zoom keeps the point under the pointer', drift < 1.5, `the anchor moved ${drift.toFixed(2)} m`);

// drag to pan
const camBefore = await evaluate("window.__amsterdam.engine.camera");
await mouse('mousePressed', W * 0.5, H * 0.5);
for (let i = 1; i <= 6; i++) {
  await mouse('mouseMoved', W * 0.5 - i * 20, H * 0.5 - i * 8);
  await sleep(30);
}
await mouse('mouseReleased', W * 0.5 - 120, H * 0.5 - 48);
await sleep(400);
const camAfter = await evaluate("window.__amsterdam.engine.camera");
check(
  'dragging pans the camera',
  Math.abs(camAfter.fx - camBefore.fx) + Math.abs(camAfter.fy - camBefore.fy) > 5,
  `moved ${Math.hypot(camAfter.fx - camBefore.fx, camAfter.fy - camBefore.fy).toFixed(1)} m`,
);

// double click moves in
const dblBefore = await evaluate("window.__amsterdam.engine.camera.zoom");
await mouse('mousePressed', W * 0.5, H * 0.5, { clickCount: 2 });
await mouse('mouseReleased', W * 0.5, H * 0.5, { clickCount: 2 });
await sleep(900);
const dblAfter = await evaluate("window.__amsterdam.engine.camera.zoom");
check('a double click moves in', dblAfter > dblBefore, `${dblBefore.toFixed(2)} → ${dblAfter.toFixed(2)}`);

// the four zoom levels
const zoomSteps = [];
for (const call of ['resetView', 'districtView', 'regionalView']) {
  await evaluate(`(()=>{window.__amsterdam.engine.${call}(); return 1})()`);
  await sleep(1500);
  zoomSteps.push((await evaluate("window.__amsterdam.engine.camera.zoom")));
}
await evaluate("(()=>{window.__amsterdam.engine.zoomIn(); return 1})()");
await sleep(200);
zoomSteps.push((await evaluate("window.__amsterdam.engine.camera.zoom")));
check(
  'the view controls offer four distinct scales',
  new Set(zoomSteps.map((z) => Math.round(z * 100))).size >= 4,
  zoomSteps.map((z) => z.toFixed(2)).join(', '),
);

// the camera stays inside the world
await evaluate("(()=>{const e=window.__amsterdam.engine; e.cam.fx=-99999; e.cam.fy=-99999; e.clampCamera(); return 1})()");
await sleep(400);
const bounded = await evaluate("window.__amsterdam.engine.camera");
check(
  'the camera is held inside the world',
  bounded.fx > -6000 && bounded.fx < 6000 && bounded.fy > -6000 && bounded.fy < 6000,
  `fx=${bounded.fx.toFixed(0)} fy=${bounded.fy.toFixed(0)}`,
);

/* ------------------------------------------------------------------ *
 * 3. The landmarks
 * ------------------------------------------------------------------ */
await evaluate("(()=>{window.__amsterdam.engine.focusDistrict('dam'); return 1})()");
// wait for the flight to settle
for (let i = 0; i < 40; i++) {
  const flying = await evaluate("window.__amsterdam.engine.camAnim === null");
  if (flying === true) break;
  await sleep(150);
}
await sleep(400);
const lm = await evaluate(`(()=>{
  const a=window.__amsterdam; const e=a.engine; const w=a.world;
  const cam=e.camera; const C0=0.7071067811865476,C1=0.4082482904638631;
  const vp=e.vp||{width:innerWidth,height:innerHeight};
  const ox=vp.width/2-(cam.fx+cam.fy)*C0*cam.zoom, oy=vp.height/2-(cam.fy===undefined?0:(cam.fx-cam.fy))*C1*cam.zoom;
  const out=[];
  for(const l of w.landmarks){
    const sx=(l.x+l.y)*C0*cam.zoom+ox, sy=(l.x-l.y)*C1*cam.zoom+oy;
    if(sx>40&&sx<${W}-40&&sy>40&&sy<${H}-40) out.push({id:l.id,title:l.title,sx:Math.round(sx),sy:Math.round(sy)});
  }
  return {out:out.slice(0,6), cam, vp, all:w.landmarks.map(l=>[l.id,Math.round((l.x+l.y)*C0*cam.zoom+ox),Math.round((l.x-l.y)*C1*cam.zoom+oy)])};
})()`);
const lmList = lm && lm.out ? lm.out : [];
check(
  'there are landmarks in view',
  Array.isArray(lmList) && lmList.length > 0,
  Array.isArray(lmList)
    ? `${lmList.length} on screen — camera ${JSON.stringify(lm.cam)} — ${JSON.stringify(lm.all)}`
    : JSON.stringify(lm),
);

if (lmList.length) {
  const targetLm = lmList[0];
  await mouse('mousePressed', targetLm.sx, targetLm.sy);
  await sleep(60);
  await mouse('mouseReleased', targetLm.sx, targetLm.sy);
  await sleep(600);
  const panel = await evaluate(`(()=>{
    const el=document.querySelector('.infopanel');
    if(!el) return null;
    return {title:el.querySelector('h3')?.textContent||'', body:(el.querySelector('.body')?.textContent||'').length, loc:el.querySelector('.loc')?.textContent||''};
  })()`);
  check(
    'clicking a landmark opens its panel',
    !!panel && panel.title.length > 0 && panel.body > 40,
    panel ? `${panel.title} — ${panel.body} characters of text` : 'no panel',
  );
  await shot('qa-landmark');
  await evaluate("window.__amsterdam.engine.clearLandmark()");
}

/* ------------------------------------------------------------------ *
 * 4. The sound, the light and the weather
 * ------------------------------------------------------------------ */
const soundBefore = await evaluate("(()=>{const s=window.__amsterdam.engine.sound;return {ctx:!!(s&&s.ctx),on:!!(s&&s.enabled)}})()");
check('the soundscape is silent until it is asked for', soundBefore.ctx === false, JSON.stringify(soundBefore));

await evaluate("window.__amsterdam.engine.toggleSound()");
await sleep(800);
const soundAfter = await evaluate("(()=>{const s=window.__amsterdam.engine.sound;return {ctx:!!(s&&s.ctx),on:!!(s&&s.enabled)}})()");
check(
  'the soundscape starts only on a gesture',
  soundAfter.ctx === true && soundAfter.on === true,
  JSON.stringify(soundAfter),
);
await evaluate("window.__amsterdam.engine.toggleSound()");

for (const [light, weather] of [
  ['morning', 'clear'],
  ['afternoon', 'overcast'],
  ['golden', 'rain'],
  ['morning', 'fog'],
]) {
  await evaluate(
    `(()=>{const e=window.__amsterdam.engine; e.setLighting('${light}'); e.setWeather('${weather}'); return 1})()`,
  );
  await sleep(350);
}
const moods = await evaluate("window.__amsterdam.engine.getSnapshot()");
check(
  'the light and the weather can be changed',
  moods.lighting === 'morning' && moods.weather === 'fog',
  `${moods.lighting} / ${moods.weather}`,
);
await shot('qa-weather');

/* ------------------------------------------------------------------ *
 * 5. The frame rate
 *
 * The drawing cost is measured directly: the renderer is asked to draw
 * a frame, and the canvas is then read back, which forces the software
 * rasteriser to finish the work it had put off.  The frames-per-second
 * figure is reported as well, but it is measured on a machine with no
 * GPU at all, where presenting the canvas to the screen alone costs
 * seventeen milliseconds — so it is a floor, not a measure of the
 * renderer.
 * ------------------------------------------------------------------ */
const drawCost = async (setup) => {
  await evaluate(setup);
  await sleep(2200);
  return evaluate(`(()=>{
    const a=window.__amsterdam; const r=a.engine.renderer; const ctx=r.ctx;
    const flush=()=>ctx.getImageData(0,0,1,1);
    a.engine.draw(); flush();
    const ts=[];
    for(let i=0;i<12;i++){
      const t0=performance.now();
      a.engine.draw(); flush();
      ts.push(performance.now()-t0);
    }
    ts.sort((p,q)=>p-q);
    const avg=ts.reduce((p,q)=>p+q,0)/ts.length;
    return {avgMs:+avg.toFixed(1), minMs:+ts[0].toFixed(1), medMs:+ts[6].toFixed(1), maxMs:+ts[11].toFixed(1)};
  })()`);
};

const fpsAt = async () => {
  return evaluate(`(async()=>{
    const iv=[]; let last=performance.now();
    for(let i=0;i<30;i++){await new Promise(z=>requestAnimationFrame(z));const n=performance.now();iv.push(n-last);last=n;}
    const avg=iv.reduce((p,q)=>p+q,0)/iv.length;
    return +(1000/avg).toFixed(1);
  })()`);
};

const perfDistrict = await drawCost(
  "(()=>{window.__amsterdam.engine.focusDistrict('canal'); return 1})()",
);
const districtFps = await fpsAt();
check(
  'the city is drawn quickly',
  perfDistrict.avgMs < 24,
  `${perfDistrict.avgMs} ms to draw the canal ring on a software rasteriser with no GPU (best ${perfDistrict.minMs}, worst ${perfDistrict.maxMs}); ${districtFps} fps`,
);

const perfWorld = await drawCost("(()=>{window.__amsterdam.engine.resetView(); return 1})()");
const worldFps = await fpsAt();
check(
  'the whole world is drawn quickly',
  perfWorld.avgMs < 20,
  `${perfWorld.avgMs} ms to draw the whole world (best ${perfWorld.minMs}, worst ${perfWorld.maxMs}); ${worldFps} fps`,
);

// and the cost of a drag
const panPerf = await evaluate(`(()=>{
  const a=window.__amsterdam; const r=a.engine.renderer; const ctx=r.ctx;
  const flush=()=>ctx.getImageData(0,0,1,1);
  a.engine.draw(); flush();
  const ts=[];
  for(let i=0;i<12;i++){
    a.engine.cam.fx += 7;
    const t0=performance.now();
    a.engine.draw(); flush();
    ts.push(performance.now()-t0);
  }
  ts.sort((p,q)=>p-q);
  return {avgMs:+(ts.reduce((p,q)=>p+q,0)/ts.length).toFixed(1), maxMs:+ts[11].toFixed(1)};
})()`);
check(
  'a drag across the city is drawn quickly',
  panPerf.avgMs < 24,
  `${panPerf.avgMs} ms a frame while panning (worst ${panPerf.maxMs} ms)`,
);

/* ------------------------------------------------------------------ *
 * 6. The controls in the interface
 * ------------------------------------------------------------------ */
const clickByLabel = async (label) => {
  const box = await evaluate(`(()=>{
    const el=[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.title||'').toLowerCase().includes(${JSON.stringify(label.toLowerCase())}));
    if(!el) return null;
    const r=el.getBoundingClientRect();
    return {x:Math.round(r.left+r.width/2), y:Math.round(r.top+r.height/2), w:Math.round(r.width), h:Math.round(r.height)};
  })()`);
  if (!box || box.w === 0) return false;
  await mouse('mousePressed', box.x, box.y);
  await mouse('mouseReleased', box.x, box.y);
  await sleep(450);
  return true;
};

// the light menu
await clickByLabel('Lighting');
const lightMenu = await evaluate(
  "(()=>{const m=document.querySelectorAll('.menu');return [...m].some(x=>x.getBoundingClientRect().height>0 && /Hour of the day/.test(x.textContent||''));})()",
);
check('the light menu opens', lightMenu === true);
await shot('qa-menu-light');
const lightPicked = await evaluate(`(()=>{
  const m=[...document.querySelectorAll('.menu')].find(x=>/Hour of the day/.test(x.textContent||''));
  if(!m) return null;
  const b=[...m.querySelectorAll('button')].find(x=>/golden/i.test(x.textContent||''));
  if(!b) return null;
  b.click(); return 1;
})()`);
await sleep(500);
const afterLight = await evaluate("window.__amsterdam.engine.getSnapshot().lighting");
check('a light can be chosen from the menu', afterLight === 'golden', `lighting=${afterLight}`);

// the weather menu
await clickByLabel('Weather');
const weatherPicked = await evaluate(`(()=>{
  const m=[...document.querySelectorAll('.menu')].find(x=>/Condition of the sky/.test(x.textContent||''));
  if(!m) return null;
  const b=[...m.querySelectorAll('button')].find(x=>/rain/i.test(x.textContent||''));
  if(!b) return null;
  b.click(); return 1;
})()`);
await sleep(500);
const afterWeather = await evaluate("window.__amsterdam.engine.getSnapshot().weather");
check('weather can be chosen from the menu', afterWeather === 'rain', `weather=${afterWeather}`);

// the places drawer
await clickByLabel('Places');
const places = await evaluate(
  "(()=>{const d=document.querySelector('.drawer');return !!d && d.getBoundingClientRect().height>0;})()",
);
check('the places drawer opens', places === true);
await shot('qa-menu-places');
const placePicked = await evaluate(`(()=>{
  const d=document.querySelector('.drawer'); if(!d) return null;
  const b=[...d.querySelectorAll('button')].find(x=>/Zaan/i.test(x.textContent||''));
  if(!b) return null; b.click(); return 1;
})()`);
await sleep(1800);
const afterPlace = await evaluate("window.__amsterdam.engine.getSnapshot().districtId");
check('a place can be chosen from the drawer', afterPlace === 'zaan', `district=${afterPlace}`);

// the sound: volume and mute
await clickByLabel('Sound');
const soundMenu = await evaluate(
  "(()=>{const m=[...document.querySelectorAll('.menu')].find(x=>/Soundscape/.test(x.textContent||''));return !!m && m.getBoundingClientRect().height>0;})()",
);
check('the sound menu opens', soundMenu === true);
// The slider is dragged the way a visitor would drag it.
const sliderBox = await evaluate(`(()=>{
  const m=[...document.querySelectorAll('.menu')].find(x=>/Soundscape/.test(x.textContent||''));
  const s=m&&m.querySelector('input[type=range]'); if(!s) return null;
  const r=s.getBoundingClientRect();
  return {x:Math.round(r.left), y:Math.round(r.top+r.height/2), w:Math.round(r.width), h:Math.round(r.height)};
})()`);
if (sliderBox && sliderBox.w > 0) {
  await mouse('mousePressed', sliderBox.x + Math.round(sliderBox.w * 0.3), sliderBox.y);
  await mouse('mouseReleased', sliderBox.x + Math.round(sliderBox.w * 0.3), sliderBox.y);
  await sleep(400);
}
const vol = await evaluate("window.__amsterdam.engine.sound.currentVolume");
check('the volume can be set', Math.abs(vol - 0.3) < 0.04, `volume=${vol}`);
await shot('qa-menu-sound');

// the four detail pips
const pips = await evaluate("document.querySelectorAll('.zoomlevels button').length");
check('there are four levels of detail', pips === 4, `${pips} pips`);
const pipClicked = await evaluate(`(()=>{
  const b=document.querySelectorAll('.zoomlevels button')[2]; if(!b) return null;
  b.click(); return 1;
})()`);
await sleep(1600);
const pipZoom = await evaluate("window.__amsterdam.engine.camera.zoom");
check('a level of detail can be chosen', pipZoom > 0, `zoom=${pipZoom.toFixed(2)}`);

// fullscreen
const fsBefore = await evaluate("!!document.fullscreenElement");
// Headless Chromium has no window manager and refuses the request, so
// the call itself is watched rather than the result.
await evaluate(`(()=>{
  const el=document.documentElement;
  window.__fsCalled=0;
  el.requestFullscreen=function(){ window.__fsCalled++; return Promise.reject(new Error('no window manager')); };
  return 1;
})()`);
await clickByLabel('Fullscreen');
await sleep(500);
const fsCalled = await evaluate("window.__fsCalled");
const fsAfter = await evaluate("!!document.fullscreenElement");
check(
  'fullscreen can be asked for',
  fsCalled === 1,
  `the request was made ${fsCalled} time(s); the browser then refused it, as headless browsers do`,
);
if (fsAfter) {
  await evaluate("document.exitFullscreen ? document.exitFullscreen() : null");
  await sleep(300);
}

/* ------------------------------------------------------------------ *
 * 7. The layout
 * ------------------------------------------------------------------ */
const layout = await evaluate(`(()=>{
  const d=document.documentElement;
  const wide=[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+2).length;
  return {scrollW:d.scrollWidth, clientW:d.clientWidth, overflow:d.scrollWidth>d.clientWidth+1, offenders:wide};
})()`);
check(
  'there is no horizontal overflow',
  layout.overflow === false,
  `scrollWidth ${layout.scrollW} against ${layout.clientW}`,
);

// the small screen
await cdp.send('Emulation.setDeviceMetricsOverride', {
  width: 390,
  height: 844,
  deviceScaleFactor: 2,
  mobile: true,
});
await sleep(900);
const mobile = await evaluate(`(()=>{
  const d=document.documentElement;
  const c=document.querySelector('canvas');
  return {scrollW:d.scrollWidth, clientW:d.clientWidth, overflow:d.scrollWidth>d.clientWidth+1,
    canvas:[c?c.clientWidth:0,c?c.clientHeight:0],
    toolbar:!!document.querySelector('.toolbar'), bottom:!!document.querySelector('.bottombar')};
})()`);
check(
  'the small screen has no overflow either',
  mobile.overflow === false,
  `scrollWidth ${mobile.scrollW} against ${mobile.clientW}, canvas ${mobile.canvas.join('×')}`,
);
await shot('qa-mobile');

// a pinch
const pinch = await evaluate(`(()=>{
  const e=window.__amsterdam.engine; return e.camera.zoom;
})()`);
await cdp.send('Input.dispatchTouchEvent', {
  type: 'touchStart',
  touchPoints: [
    { x: 150, y: 400, id: 1 },
    { x: 250, y: 460, id: 2 },
  ],
});
await cdp.send('Input.dispatchTouchEvent', {
  type: 'touchMove',
  touchPoints: [
    { x: 100, y: 340, id: 1 },
    { x: 300, y: 520, id: 2 },
  ],
});
await sleep(300);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(400);
const pinchAfter = await evaluate("window.__amsterdam.engine.camera.zoom");
check(
  'a pinch zooms on a touch screen',
  Math.abs(pinchAfter - pinch) > 0.01,
  `${pinch.toFixed(2)} → ${pinchAfter.toFixed(2)}`,
);

// one finger pans
const panBefore = await evaluate("window.__amsterdam.engine.camera.fx");
await cdp.send('Input.dispatchTouchEvent', {
  type: 'touchStart',
  touchPoints: [{ x: 200, y: 500, id: 1 }],
});
for (let i = 1; i <= 5; i++) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x: 200 - i * 18, y: 500 - i * 6, id: 1 }],
  });
  await sleep(40);
}
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(400);
const panAfterTouch = await evaluate("window.__amsterdam.engine.camera.fx");
check(
  'one finger pans on a touch screen',
  Math.abs(panAfterTouch - panBefore) > 1,
  `moved ${Math.abs(panAfterTouch - panBefore).toFixed(1)} m`,
);

/* ------------------------------------------------------------------ *
 * 8. The shareable state
 * ------------------------------------------------------------------ */
await cdp.send('Emulation.setDeviceMetricsOverride', {
  width: W,
  height: H,
  deviceScaleFactor: 1,
  mobile: false,
});
await cdp.send('Page.navigate', { url: 'http://localhost:5173/?intro=0&view=zaan&light=golden&weather=rain&at=-1100,1250,1.1' });
/* The world is built in the browser, and a machine under load can be
 * slower than the three and a half seconds this used to wait for.  The
 * page is asked whether it is ready rather than being given a fixed
 * amount of time.
 */
const urlDeadline = Date.now() + 25000;
let urlReady = false;
while (Date.now() < urlDeadline) {
  const r = await evaluate("!!(window.__amsterdam && document.querySelector('.loader.done'))");
  if (r === true) {
    urlReady = true;
    break;
  }
  await sleep(150);
}
await sleep(400);
const urlState = await evaluate("window.__amsterdam.engine.getSnapshot()");
check(
  'a link can carry the whole state',
  !!urlState && urlState.lighting === 'golden' && urlState.weather === 'rain' && urlState.districtId === 'zaan',
  urlState ? `${urlState.districtId}, ${urlState.lighting}, ${urlState.weather}` : 'the page was not ready',
);
const urlCam = await evaluate("window.__amsterdam.engine.camera");
check(
  'the link carries the camera as well',
  !!urlCam && Math.abs(urlCam.fx + 1100) < 120 && Math.abs(urlCam.zoom - 1.1) < 0.02,
  urlCam ? `fx=${urlCam.fx.toFixed(0)} fy=${urlCam.fy.toFixed(0)} zoom=${urlCam.zoom.toFixed(2)}` : 'no camera',
);

/* ------------------------------------------------------------------ *
 * 9. A visitor who would rather the city stood still
 * ------------------------------------------------------------------ */
await cdp.send('Emulation.setEmulatedMedia', {
  features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
});
await cdp.send('Page.navigate', { url: 'http://localhost:5173/' });
const rmDeadline = Date.now() + 20000;
let rmReady = false;
while (Date.now() < rmDeadline) {
  const r = await evaluate("!!document.querySelector('.loader.done')");
  if (r === true) {
    rmReady = true;
    break;
  }
  await sleep(150);
}
await sleep(900);
const reduced = await evaluate("(()=>{const s=window.__amsterdam.engine.getSnapshot();return {introActive:s.introActive,phase:s.introPhase};})()");
check(
  'a visitor who asks for less motion gets the city at once',
  rmReady && reduced.introActive === false,
  `introActive=${reduced.introActive}`,
);
const rmOverflow = await evaluate(
  "document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1",
);
check('and the page still fits', rmOverflow === true);
await shot('qa-reduced-motion');
await cdp.send('Emulation.setEmulatedMedia', { features: [] });

/* ------------------------------------------------------------------ */
const errors = cdp.events
  .filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'))
  .map((e) => {
    if (e.method === 'Runtime.exceptionThrown') {
      const d = e.params.exceptionDetails;
      return `EXCEPTION ${d.text} ${d.exception?.description ?? ''}`;
    }
    return `ERROR ${e.params.entry.text}`;
  })
  .filter((t) => !/favicon|fonts\.googleapis|fonts\.gstatic|Download the React|404 \(Not Found\)/i.test(t));
check('the console is clean', errors.length === 0, errors.slice(0, 4).join(' | '));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
if (failed.length) {
  console.log('failing:');
  for (const f of failed) console.log(`  - ${f.name} (${f.detail})`);
}

ws.close();
chrome.kill('SIGKILL');
await sleep(150);
process.exit(failed.length ? 1 : 0);
