/** Game lifecycle probes. Verifies that per-window game state, timers,
 * background computation and animation frames stay bound to their owning
 * window: repeated open/close and New Game cycles leave no live intervals,
 * timeouts, animation frames or workers behind; a stale computer move can
 * never land on a fresh or closed board; difficulty/statistics preferences
 * stay shared and persistent while in-progress games stay independent.
 * Canvas, layout and device permissions are mocked; these probes establish
 * DOM/application state behavior, not visual fidelity. */
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { Window } from "happy-dom";
import { createDesktop } from "../packages/shell/index.js";
import { bestChessMove } from "../packages/apps-games/engines.js";

let window, desktop;

/* ---- Resource instrumentation: every live interval, timeout, animation
 * frame and worker is tracked so leaks are directly observable. ---- */
const real = {
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval,
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
};
const live = { intervals: new Set(), timeouts: new Set(), frames: new Map() };
const workers = new Set();
const settle = (ms = 20) => new Promise((resolve) => real.setTimeout(resolve, ms));
const snapshot = () => ({
  intervals: live.intervals.size,
  timeouts: live.timeouts.size,
  frames: live.frames.size,
  workers: workers.size,
});

class FakeWorker {
  constructor(url) {
    this.url = String(url);
    this.onmessage = null;
    this.onerror = null;
    this.terminated = false;
    this.lastMessage = null;
    workers.add(this);
  }
  postMessage(data) {
    this.lastMessage = data;
  }
  terminate() {
    this.terminated = true;
    workers.delete(this);
  }
  deliver(data) {
    this.onmessage?.({ data });
  }
}

function byText(root, text) {
  const match = [...root.querySelectorAll("button")].find(
    (b) => b.textContent.trim() === text,
  );
  assert.ok(match, `Button "${text}" exists`);
  return match;
}
function menu(win, group, item) {
  byText(win.body.querySelector(".menubar"), group).click();
  const popup = desktop.host.querySelector(".context-menu");
  assert.ok(popup, `Menu ${group} opens`);
  byText(popup, item).click();
}
async function until(fn, timeout = 3500, step = 100) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (fn()) return true;
    await settle(step);
  }
  return fn();
}

before(async () => {
  window = new Window({
    url: "https://vista.test/",
    width: 1366,
    height: 768,
    settings: { disableCSSFileLoading: true, disableJavaScriptFileLoading: true },
  });
  for (const name of [
    "window", "document", "navigator", "Node", "HTMLElement",
    "HTMLCanvasElement", "HTMLMediaElement", "Event", "KeyboardEvent",
    "CustomEvent", "MouseEvent", "DOMParser", "FileReader", "localStorage",
    "getSelection",
  ]) {
    const value =
      name === "window"
        ? window
        : name === "getSelection"
          ? window.getSelection.bind(window)
          : window[name];
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  }
  globalThis.innerWidth = 1366;
  globalThis.innerHeight = 768;
  globalThis.devicePixelRatio = 1;
  let frameId = 0;
  globalThis.requestAnimationFrame = (fn) => {
    const id = ++frameId;
    const handle = { id, fn, timer: null };
    live.frames.set(id, handle);
    handle.timer = real.setTimeout(() => {
      if (!live.frames.has(id)) return;
      live.frames.delete(id);
      fn(performance.now());
    }, 16);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    const handle = live.frames.get(id);
    if (handle) real.clearTimeout(handle.timer);
    live.frames.delete(id);
  };
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  globalThis.setInterval = (fn, delay, ...args) => {
    const timer = real.setInterval(fn, delay, ...args);
    live.intervals.add(timer);
    return timer;
  };
  globalThis.clearInterval = (timer) => {
    live.intervals.delete(timer);
    real.clearInterval(timer);
  };
  globalThis.setTimeout = (fn, delay, ...args) => {
    const timer = real.setTimeout((...inner) => {
      live.timeouts.delete(timer);
      fn(...inner);
    }, delay, ...args);
    live.timeouts.add(timer);
    return timer;
  };
  globalThis.clearTimeout = (timer) => {
    live.timeouts.delete(timer);
    real.clearTimeout(timer);
  };
  globalThis.Worker = FakeWorker;
  globalThis.Image = class {
    constructor() {
      this.naturalWidth = this.width = 1920;
      this.naturalHeight = this.height = 1200;
    }
    decode() {
      return Promise.resolve();
    }
  };
  globalThis.Audio = class {
    addEventListener() {}
    play() {
      return Promise.resolve();
    }
    pause() {}
  };
  globalThis.ImageData = class {
    constructor(data, width, height) {
      this.data = data;
      this.width = width;
      this.height = height;
    }
  };
  Object.defineProperties(window.HTMLElement.prototype, {
    clientWidth: {
      get() {
        return parseFloat(this.style.width) || 1366;
      },
    },
    clientHeight: {
      get() {
        return parseFloat(this.style.height) || 734;
      },
    },
  });
  const gradient = { addColorStop() {} };
  const context = new Proxy(
    {
      getImageData(x, y, w, h) {
        return new ImageData(new Uint8ClampedArray(w * h * 4), w, h);
      },
      createRadialGradient() {
        return gradient;
      },
      createLinearGradient() {
        return gradient;
      },
      measureText() {
        return { width: 20 };
      },
    },
    {
      get(target, key) {
        return key in target ? target[key] : () => {};
      },
      set(target, key, value) {
        target[key] = value;
        return true;
      },
    },
  );
  window.HTMLCanvasElement.prototype.getContext = function (type) {
    return type === "2d" ? context : null;
  };
  window.HTMLCanvasElement.prototype.toBlob = function (callback, type) {
    callback(new Blob(["test image"], { type }));
  };
  window.HTMLMediaElement.prototype.pause = function () {};
  window.HTMLMediaElement.prototype.load = function () {};
  window.localStorage.setItem(
    "vista.settings.v1",
    JSON.stringify({ showWelcome: false, sidebar: false, renderer: "canvas2d" }),
  );
  const root = window.document.createElement("main");
  window.document.body.append(root);
  desktop = await createDesktop(root);
  await settle(60);
});

after(async () => {
  desktop?.dispose();
  await settle(100);
  assert.deepEqual(
    snapshot(),
    { intervals: 0, timeouts: 0, frames: 0, workers: 0 },
    "desktop dispose releases every tracked resource",
  );
  globalThis.setInterval = real.setInterval;
  globalThis.clearInterval = real.clearInterval;
  globalThis.setTimeout = real.setTimeout;
  globalThis.clearTimeout = real.clearTimeout;
  await window.happyDOM.abort();
});

test("Minesweeper windows keep separate clocks and boards; stats and difficulty stay shared and persistent", async () => {
  const a = await desktop.open("minesweeper");
  const b = await desktop.open("minesweeper");
  assert.notEqual(a.id, b.id);
  const clock = (w) => w.body.querySelectorAll(".mine-counter")[1].textContent;
  const face = (w) => w.body.querySelector(".mine-reset").textContent;

  // Start only A's game; B must stay untouched.
  a.body.querySelector(".mine-cell").click();
  assert.ok(
    await until(() => clock(a) !== "000"),
    "A's clock advances after the first reveal",
  );
  assert.equal(clock(b), "000", "B's clock stays at zero");
  assert.ok(
    [...b.body.querySelectorAll(".mine-cell")].every((el) =>
      el.getAttribute("aria-label").startsWith("Unopened"),
    ),
    "B's board stays fully unopened",
  );

  // Finish A's game (win or loss); stats must be recorded exactly once.
  let guard = 0;
  while (!["☹", "☻"].includes(face(a)) && guard++ < 500) {
    const target = [...a.body.querySelectorAll(".mine-cell")].find((el) =>
      el.getAttribute("aria-label").startsWith("Unopened"),
    );
    assert.ok(target, "an unopened cell remains");
    target.click();
  }
  assert.ok(guard < 500, "A's game finishes");
  const stats = desktop.settings.get("mineStats", {});
  assert.equal(stats.Beginner?.played, 1, "one finished game recorded once");
  assert.equal(face(b), "☺", "B's game is still in progress");

  // Difficulty is a shared, persisted preference; in-progress games keep theirs.
  menu(a, "Game", "Expert");
  assert.equal(desktop.settings.get("mineDifficulty"), "Expert");
  assert.equal(
    JSON.parse(window.localStorage.getItem("vista.settings.v1")).mineDifficulty,
    "Expert",
    "difficulty persists to storage",
  );
  const c = await desktop.open("minesweeper");
  assert.equal(
    c.body.querySelector(".game-footer span").textContent,
    "Expert",
    "new windows follow the shared difficulty",
  );
  assert.equal(
    b.body.querySelector(".game-footer span").textContent,
    "Beginner",
    "in-progress windows keep their own difficulty",
  );
  desktop.settings.set("mineDifficulty", "Beginner");
  for (const win of [a, b, c]) await win.forceClose();
  assert.equal(desktop.wm.windows.length, 0);
});

test("Solitaire undo restores cards, score and hints; parallel windows and repeated New Game stay independent", async () => {
  const a = await desktop.open("solitaire");
  const b = await desktop.open("solitaire");
  const status = (w) => w.body.querySelector(".statusbar").textContent;
  const top = (w) => w.body.querySelector(".solitaire-top");
  const faceUp = (w) =>
    w.body.querySelectorAll(".solitaire-tableau .card:not(.back)").length;

  assert.match(status(a), /Score: 0/);
  assert.equal(faceUp(a), 7, "fresh deal shows seven face-up cards");
  top(a).children[0].click(); // deal from the stock
  assert.match(status(a), /Moves: 1/);
  assert.equal(
    top(a).children[1].querySelectorAll(".card").length,
    1,
    "waste shows the dealt card",
  );
  assert.match(status(b), /Moves: 0/);
  assert.equal(
    top(b).children[1].querySelectorAll(".card").length,
    0,
    "the second window's waste stays empty",
  );

  const key = (w, init) =>
    w.el.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }),
    );
  key(a, { key: "z", ctrlKey: true });
  assert.match(status(a), /Score: 0/);
  assert.match(status(a), /Moves: 0/);
  assert.equal(top(a).children[1].querySelectorAll(".card").length, 0, "undo empties the waste");
  assert.equal(faceUp(a), 7, "undo restores the tableau faces");

  // Hints after undo must agree with the restored board.
  key(a, { key: "h" });
  assert.match(status(a), /^Hint:|No legal moves/);
  for (const el of a.body.querySelectorAll(".card.sel, .card.selected"))
    assert.ok(!el.classList.contains("back"), "hint never selects a face-down card");

  // Repeated New Game must not accumulate state.
  for (let i = 0; i < 20; i++) key(a, { key: "F2" });
  assert.match(status(a), /Score: 0/);
  assert.match(status(a), /Moves: 0/);
  assert.equal(faceUp(a), 7);
  for (const win of [a, b]) await win.forceClose();
});

test("Chess computation is invalidated by New Game, by close, and cannot reach another window", async () => {
  const cell = (w, square) =>
    [...w.body.querySelectorAll(".chess-cell")].find((el) =>
      el.getAttribute("aria-label")?.startsWith(square + " "),
    );
  const log = (w) => w.body.querySelectorAll(".chess-moves div").length;
  const status = (w) => w.body.querySelector(".statusbar").textContent;
  const key = (w, k) =>
    w.el.dispatchEvent(
      new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }),
    );
  const move = (w, from, to) => {
    cell(w, from).click();
    cell(w, to).click();
  };
  const reply = (worker) => {
    const msg = worker.lastMessage;
    worker.deliver({ id: msg.id, ...bestChessMove(msg.state, 1, 50) });
  };

  // Case 1: New Game while the computer is thinking.
  const a = await desktop.open("chess");
  move(a, "e2", "e4");
  assert.match(status(a), /thinking/i);
  assert.equal(workers.size, 1, "one background search runs");
  const first = [...workers][0];
  key(a, "F2");
  assert.equal(log(a), 0, "New Game clears the move log");
  reply(first); // the stale answer arrives after the reset
  await settle();
  assert.ok(first.terminated, "the stale worker was terminated");
  assert.equal(log(a), 0, "no late move lands on the fresh board");
  assert.match(status(a), /White to move/);

  // Case 2: closing the window mid-thought.
  move(a, "d2", "d4");
  const second = [...workers][0];
  assert.ok(second && !second.terminated, "a new search is running");
  await a.forceClose();
  assert.ok(second.terminated, "closing terminates the worker");
  reply(second);
  await settle();
  assert.equal(workers.size, 0, "no worker survives its window");

  // Case 3: a stale answer cannot reach another window's board.
  const b = await desktop.open("chess");
  const c = await desktop.open("chess");
  move(b, "e2", "e4");
  const third = [...workers][0];
  await b.forceClose();
  reply(third);
  await settle();
  assert.equal(log(c), 0, "the other window's board is untouched");
  assert.match(status(c), /White to move/);
  await c.forceClose();
  assert.equal(workers.size, 0);
});

test("Hearts AI and collect timers die with their window", async () => {
  const win = await desktop.open("hearts");
  const hand = () => [...win.body.querySelectorAll(".hearts-hand .card")];
  const baseline = new Set(live.timeouts);
  for (let i = 0; i < 3; i++) hand()[i].click();
  byText(win.body, "Pass Cards").click();
  const active = () =>
    win.body.querySelector(".hearts-scores .active b")?.textContent;
  if (active() === "You") {
    const before = hand().length;
    for (let i = 0; i < before && hand().length === before; i++) hand()[i].click();
    assert.equal(hand().length, before - 1, "a legal card was played");
  }
  const pending = [...live.timeouts].filter((t) => !baseline.has(t));
  assert.ok(pending.length >= 1, "an AI/collect timer is pending");
  await win.forceClose();
  assert.ok(
    pending.every((t) => !live.timeouts.has(t)),
    "closing clears the pending game timer",
  );
  await settle(500);
  assert.equal(
    live.timeouts.size,
    baseline.size,
    "no game timer fires after the window is gone",
  );
});

test("Mahjong shuffle keeps geometry and never reports failure for a fresh board", async () => {
  const win = await desktop.open("mahjong");
  const tiles = () => [...win.body.querySelectorAll(".mahjong-tile")];
  const geometry = () => tiles().map((el) => `${el.style.left},${el.style.top}`);
  const before = geometry();
  assert.equal(tiles().length, 68, "the layout deals 68 tiles");
  menu(win, "Game", "Shuffle Remaining Tiles");
  assert.equal(tiles().length, 68, "shuffle keeps every tile");
  assert.deepEqual(geometry(), before, "shuffle keeps every tile position");
  assert.ok(
    !/cannot be shuffled/.test(win.body.querySelector(".statusbar").textContent),
    "a solvable board never reports a failed shuffle",
  );
  await win.forceClose();
});

test("Purble mismatch timer is a bounded, invalidated transient after close", async () => {
  const win = await desktop.open("purble");
  [...win.body.querySelectorAll("button")]
    .find((b) => b.textContent.includes("Purble Pairs"))
    .click();
  const hidden = () =>
    [...win.body.querySelectorAll(".memory-card")].filter(
      (el) => el.textContent === "?",
    );
  const baseline = new Set(live.timeouts);
  let pending = [];
  for (let attempt = 0; attempt < 8 && !pending.length; attempt++) {
    const pair = hidden().slice(0, 2);
    if (pair.length < 2) break;
    pair[0].click();
    pair[1].click();
    pending = [...live.timeouts].filter((t) => !baseline.has(t));
  }
  assert.ok(pending.length >= 1, "a mismatch schedules the hide timer");
  await win.forceClose();
  await settle(1000);
  assert.ok(
    pending.every((t) => !live.timeouts.has(t)),
    "the hide timer self-expires without writing back",
  );
  assert.ok(
    live.timeouts.size <= baseline.size,
    "no timer survives or spawns after close",
  );
  assert.equal(desktop.wm.windows.length, 0);
});

test("Repeated open/close cycles release intervals, timeouts, frames and workers", async () => {
  const games = [
    "minesweeper", "solitaire", "freecell", "spider",
    "hearts", "chess", "mahjong", "purble", "inkball",
  ];
  const baseline = snapshot();
  const heapBefore = process.memoryUsage().heapUsed;
  for (let round = 0; round < 30; round++) {
    for (const id of games) {
      const win = await desktop.open(id);
      await settle(5);
      assert.ok(win?.body.childElementCount, `${id} renders`);
      await win.forceClose();
    }
  }
  await settle(500);
  const after = snapshot();
  console.log(
    `    Resource Baseline ${JSON.stringify(baseline)} -> after 270 cycles ${JSON.stringify(after)}`,
  );
  for (const kind of ["intervals", "timeouts", "frames", "workers"])
    assert.ok(
      after[kind] <= baseline[kind],
      `270 open/close cycles leak no live ${kind} (${baseline[kind]} -> ${after[kind]})`,
    );
  assert.equal(desktop.wm.windows.length, 0, "no Window survives");
  const heapAfter = process.memoryUsage().heapUsed;
  console.log(
    `    heap delta after 270 cycles: ${((heapAfter - heapBefore) / 1048576).toFixed(1)} MB`,
  );

  // The desktop stays fully usable afterwards.
  const win = await desktop.open("minesweeper");
  win.body.querySelector(".mine-cell").click();
  assert.ok(
    await until(
      () => win.body.querySelectorAll(".mine-counter")[1].textContent !== "000",
    ),
    "a fresh window's clock still runs after the stress loop",
  );
  await win.forceClose();
});
