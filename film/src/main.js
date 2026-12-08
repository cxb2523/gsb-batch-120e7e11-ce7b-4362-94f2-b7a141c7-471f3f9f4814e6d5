// The film player and the capture hooks.
//   ?capture=1&w=1920   no controls; window.film.still(spec) and window.film.renderFrame(i, opts)
import * as THREE from 'three';
import { createPipeline } from './gfx/pipeline.js';
import { makeWorld } from './world.js';
import { DURATION, SHOTS, CUT, battleTime, clockState, cameraAt } from './timeline.js';

const params = new URLSearchParams(location.search);
const capture = params.has('capture');
const W = Number(params.get('w')) || (capture ? 1920 : 1280);
const H = Math.round((W * 9) / 16);
const FPS = 30;
// Interactive frames are the single deterministic canonical sample (the exact path playback and
// window.film.renderFrame(i,{samples:1}) use), so every arrival route shows the identical frame and
// pause/scrub redraws stay well under 1 s even on a contended mid-range GPU. A heavier pause sharpen
// is available on demand via ?settleSamples=16 (the offline renderer uses 48-128 samples).
const SETTLE_SAMPLES = Number(params.get('settleSamples')) || 1;
const msaa = params.has('msaa') ? Number(params.get('msaa')) : (capture ? 0 : 4);
// QA parity knob: the capture path defaults to the full-quality 8192 shadow map; pass &shadow=4096
// to compare capture frames against the live player's exact render configuration.
const shadowSize = params.has('shadow') ? Number(params.get('shadow')) : (capture ? 8192 : 4096);

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: capture, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.autoClear = false;
renderer.localClippingEnabled = true;     // the ship the flagship breaks in two
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

let pipeline, world;

function autoFocusVolume(pos, aim, fov) {
  const dir = aim.clone().sub(pos);
  const dist = dir.length();
  const reach = dist * Math.tan(THREE.MathUtils.degToRad(fov) / 2) * 2.2;
  world.focus.center.copy(aim);
  world.focus.radius = THREE.MathUtils.clamp(reach, 28, 170);
}

function filmView(t, shutter) {
  let tt = Math.max(0, Math.min(DURATION, t + shutter * (0.34 / FPS)));
  for (const cut of [7, CUT]) if (t >= cut ? tt < cut : tt >= cut) tt = t;
  world.update(battleTime(tt), tt);
  const c = cameraAt(tt);
  autoFocusVolume(c.pos, c.aim, c.fov);
  return { ...c, aperture: c.aperture ?? 0, exposure: c.exposure ?? 1, bloom: 0.6 };
}

const vec = (a) => new THREE.Vector3(...a);
function specView(spec, shutter) {
  if (!spec.cam) return filmView(spec.t ?? 0, shutter);
  const tau = (spec.tau ?? 3) + shutter * (spec.blur ?? 0);
  world.update(tau, tau);
  const inFrame = (a) => (spec.frame === 'capital' ? world.capital.world(...a) : vec(a));
  const pos = inFrame(spec.cam), aim = inFrame(spec.aim);
  const fov = spec.fov ?? 40;
  if (spec.shadow) { world.focus.center.copy(inFrame(spec.shadow.slice(0, 3))); world.focus.radius = spec.shadow[3]; }
  else autoFocusVolume(pos, aim, fov);
  return { pos, aim, fov, roll: spec.roll ?? 0, focus: spec.focus, aperture: spec.aperture ?? 0, exposure: spec.exposure ?? 1, bloom: spec.bloom ?? 0.6 };
}

function still(spec) {
  pipeline.render(world, (shutter) => specView(spec, shutter), { samples: spec.samples ?? 24, time: spec.t ?? spec.tau ?? 0 });
}

function renderFrame(i, { samples = 24 } = {}) {
  pipeline.render(world, (shutter) => filmView(i / FPS, shutter), { samples, time: i / FPS });
}

// ---------- page controls ----------
const $ = (id) => document.getElementById(id);
let t = Number(params.get('t')) || 0;
// the player starts playing unless this is the capture page or an explicit ?t= entry
let playing = !capture && !params.has('t');
let dirty = true;        // the current t still needs its fast one-sample paint
let settled = false;     // the deterministic quality settle for the paused position is on screen
let settleQueued = false; // a preview was just painted; the quality pass runs on the next frame
let dragging = false;
let last = performance.now();
const renderMs = { preview: 0, settle: 0 };
let seekStart = performance.now(); // performance.now() of the latest clock request
let transitionMs = 0;        // in-page request -> settled-picture duration

const clampT = (v) => Math.max(0, Math.min(DURATION, Number.isFinite(v) ? v : 0));

// Every entry point (play button, space, seek bar, shot buttons, automation) goes through these,
// so the clock, the pause flag and the render schedule can never disagree.
function requestTime(v, { pause = true } = {}) {
  t = clampT(v);
  if (pause) playing = false;
  dirty = true;
  settled = false;
  settleQueued = false;
  seekStart = performance.now();
}
function togglePlay() {
  if (!playing && t >= DURATION) t = 0;          // replay from the top after the end
  playing = !playing;
  dirty = true;
  settled = false;
  settleQueued = false;
  seekStart = performance.now();
}

function controls() {
  SHOTS.forEach((shot, i) => {
    const b = document.createElement('button');
    b.style.flexGrow = shot.t1 - shot.t0;
    b.textContent = `${i + 1}  ${shot.name}`;
    // a shot jump repositions the clock; whether playback continues is the same as before
    b.onclick = () => requestTime(shot.t0, { pause: false });
    $('shots').appendChild(b);
  });
  $('play').onclick = () => togglePlay();
  const seek = $('seek');
  seek.oninput = (e) => requestTime(Number(e.target.value));
  // while the thumb is held, the browser owns the value; never write the clock back over the drag
  seek.addEventListener('pointerdown', () => { dragging = true; });
  addEventListener('pointerup', () => { dragging = false; });
  addEventListener('pointercancel', () => { dragging = false; });
  addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, [contenteditable]')) return;
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }   // single toggle, no synthetic click double-fire
  });
}

// Compact deterministic fingerprint of the canvas, read in the same task as a render so the
// non-preserved drawing buffer is still valid. Used by the consistency harness for frame identity.
function fingerprintCanvas(w = 480, h = 270) {
  const src = canvas;
  const c = fingerprintCanvas._c || (fingerprintCanvas._c = document.createElement('canvas'));
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  let hash = 0x811c9dc5, sum = 0;
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
    sum += v;
    hash = Math.imul(hash ^ d[i], 0x01000193) >>> 0;
    hash = Math.imul(hash ^ d[i + 1], 0x01000193) >>> 0;
    hash = Math.imul(hash ^ d[i + 2], 0x01000193) >>> 0;
  }
  return { hash: hash.toString(16).padStart(8, '0'), mean: +(sum / (w * h)).toFixed(2) };
}

function syncHud() {
  const seek = $('seek'), playBtn = $('play'), stateEl = $('state');
  if (!dragging && seek.value !== String(t)) seek.value = t;
  const label = playing ? 'Pause' : 'Play';
  if (playBtn.textContent !== label) playBtn.textContent = label;
  const text = `film ${t.toFixed(1)} s · battle clock ${battleTime(t).toFixed(1)} s · ${clockState(t)}`;
  if (stateEl.textContent !== text) stateEl.textContent = text;
}

function frame(now) {
  // the first frame's timestamp can be older than the end of the build
  const dt = Math.max(0, Math.min(0.25, (now - last) / 1000));
  last = now;
  if (playing) {
    t = Math.min(DURATION, t + dt);
    if (t >= DURATION) playing = false;
    dirty = true;
  }
  if (dirty) {
    // immediate one-sample paint at the exact requested time: identical code path to a playback frame
    dirty = false;
    settled = false;
    const t0 = performance.now();
    pipeline.render(world, (s) => filmView(t, s), { samples: 1, time: t });
    renderMs.preview = Math.round(performance.now() - t0);
    if (SETTLE_SAMPLES > 1) {
      // optional high-quality sharpen: paint the fast canonical frame first, then the HQ pass next frame
      settleQueued = true;
    } else {
      // default: the canonical frame IS the settled picture — no second heavy render
      settleQueued = false;
      settled = true;
      transitionMs = Math.round(performance.now() - seekStart);
    }
  } else if (!playing && !settled && settleQueued) {
    // once the position is settled, rebuild it once at deterministic full quality, then stop rendering
    settleQueued = false;
    settled = true;
    const t0 = performance.now();
    pipeline.render(world, (s) => filmView(t, s), { samples: SETTLE_SAMPLES, time: t });
    renderMs.settle = Math.round(performance.now() - t0);
    transitionMs = Math.round(performance.now() - seekStart);
  }
  syncHud();
  requestAnimationFrame(frame);
}

window.film = {
  ready: false, fps: FPS, frames: DURATION * FPS, still, renderFrame,
  // automation/verification surface: every read is a pure function of the current clock
  qa: {
    capture,
    state: () => ({ t: +t.toFixed(4), tExact: t, playing, dirty, settled, settleQueued, dragging, tau: +battleTime(t).toFixed(4), clock: clockState(t), settleSamples: SETTLE_SAMPLES, renderMs: { ...renderMs }, transitionMs }),
    requestTime: (v) => { requestTime(v); return window.film.qa.state(); },
    // seek through the same state transition as the slider input and resolve after preview+settle
    seekAndWait: (v, timeoutMs = 10000) => new Promise((resolve) => {
      const start = performance.now();
      requestTime(v);
      const check = () => {
        if (!playing && !dirty && settled) return resolve({ waited: Math.round(performance.now() - start), state: window.film.qa.state() });
        if (performance.now() - start > timeoutMs) return resolve({ timeout: true, waited: Math.round(performance.now() - start), state: window.film.qa.state() });
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    }),
    togglePlay: () => { togglePlay(); return window.film.qa.state(); },
    pause: () => {
      if (playing) { playing = false; dirty = true; settled = false; settleQueued = false; seekStart = performance.now(); }
      return window.film.qa.idle();
    },
    play: () => { togglePlay(); return window.film.qa.state(); },
    // resolve once the player has painted the preview and its quality settle for the current position
    idle: (timeoutMs = 10000) => new Promise((resolve) => {
      if (capture) return resolve({ capture: true, waited: 0 });
      if (!playing && !dirty && settled) return resolve({ waited: 0 });
      const start = performance.now();
      const check = () => {
        if (!playing && !dirty && settled) return resolve({ waited: Math.round(performance.now() - start) });
        if (performance.now() - start > timeoutMs) return resolve({ timeout: true, state: window.film.qa.state() });
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    }),
    // render an exact film time through the canonical filmView path (samples=1 is the playback frame)
    renderCanonical: (time, samples = 1) => {
      const tt = clampT(time);
      const t0 = performance.now();
      pipeline.render(world, (s) => filmView(tt, s), { samples, time: tt });
      return { t: tt, samples, ms: Math.round(performance.now() - t0), ...fingerprintCanvas() };
    },
    fingerprint: fingerprintCanvas,
    // semantic scene state for A3-style "what exists at this time" assertions
    inspect: () => ({
      t: +t.toFixed(4), tau: +battleTime(t).toFixed(4), clock: clockState(t),
      fires: world.fire.booms.map((b) => ({ t: b.t, visible: b.mesh.visible, age: b.age == null ? null : +b.age.toFixed(3) })),
      flagship: world.flagship?.inspect?.() ?? null,
      fleet: world.fleet?.inspect?.() ?? null,
      effects: world.effects?.inspect?.() ?? null,
    }),
  },
};

try {
  setTimeout(() => {
    const t0 = performance.now();
    pipeline = createPipeline(renderer, W, H, { msaa });
    world = makeWorld(renderer, { shadowSize, shared: pipeline.shared });
    // Warm every material/effect/shader path behind the loading screen. A direct scrub to a time
    // whose fires/arcs/flash have never been drawn would otherwise pay one-time driver compilation
    // inside the first interaction (observed >1.8 s); warming here keeps pause/scrub redraws <1 s.
    const warmStart = performance.now();
    try {
      for (const wt of [0, 3, 5, 7.5, 10, 11.4, 16, 20, 28, 31, 34, 36, 38.4, 42, 45]) {
        pipeline.render(world, (s) => filmView(wt, s), { samples: 1, time: wt });
      }
    } catch (warmErr) { console.warn('film warm-up failed:', warmErr); }
    const warmMs = Math.round(performance.now() - warmStart);
    window.film.info = { build: Math.round(performance.now() - t0), warmup: warmMs, parts: world.count };
    $('loading').hidden = true;
    window.film.debug = { world, cameraAt, battleTime };
    window.film.ready = true;
    if (!capture) { controls(); last = performance.now(); requestAnimationFrame(frame); }
  }, 30);
} catch (e) {
  window.filmError = String(e.stack || e);
  throw e;
}
addEventListener('error', (e) => { window.filmError = String(e.message); });
