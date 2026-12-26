// Snow drifts and snowballs drawn on one canvas over the home page's app tiles.
// Used by SnowPlay.tsx. No React in here: the canvas is redrawn many times a second.
//
// Moving the pointer along a drift rolls one snowball that follows it, grows, and
// leaves the tile swept clean behind it. Past the end of the tile it drops off.
//
// Each tile's top edge is a "ledge": a row of snow heights, one per 3px. Snow
// that is swept off a ledge turns into a snowball of matching size, and a
// snowball that bursts or melts goes back onto the ledge under it.
//
// Two or three snowballs dropped on top of each other become a snowman, whose
// face turns toward the pointer. A hard throw knocks its head off, and a
// big snowball thrown hard smashes all of it. Dropped from above, a snowball
// crushes anything half its width or less, and a whole snowman if it is heavy
// enough for its speed: the bigger the ball, the less height it needs. The ball that does
// the crushing turns to snow too.
//
// The drifts keep growing for as long as the page is open, into tall mounds, and
// carry on where they were when you come back from an app. They stop just short
// of covering the text of the tile above.
//
// While nothing moves, the canvas is redrawn only a few times a second for the
// slow piling up. It runs at full speed only while something is in motion.

type Ledge = { el: Element; x: number; y: number; w: number; h: Float32Array; full: Float32Array; peak: number };
type Ball = { x: number; y: number; vx: number; vy: number; r: number; area: number; angle: number; still: number; rest: number; seed: number; on: Ledge | null; man: Snowman | null };
/** The balls stacked on a snowball, bottom to top (the last is the head), where it looks (-1 to 1) and its little bounce when made. */
type Snowman = { upper: Part[]; lookX: number; lookY: number; pop: number };
type Part = { r: number; area: number; seed: number };
type Puff = { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number };

const COL = 3; // px per snow column
const CORNER = 12; // the tiles' rounded corners
const GRAVITY = 700; // a slow, floaty fall
const REACH_UP = 24; // how far above the snow and below a tile's top edge the pointer still rolls it
const REACH_DOWN = 24;
const SWEPT = 1; // thin layer left where a ball rolled
const MAX_R = 38;
const MIN_AREA = 90; // snow needed for the smallest snowball
const MAX_BALLS = 40;
const BURST_SPEED = 900; // one row's drop survives, two rows or a hard throw bursts
const MELT_AFTER = 45; // seconds a snowball lies still before it melts back into the snow
const LAYER = 14; // px that pile up in one "build time" (90s at the default snow amount)
const KNOCK_SPEED = 450; // a throw this hard takes a snowman's head off
const SMASH = 300; // speed times (ball's snow / snowman's snow): this much smashes it
const CRUSH_WIDTH = 2; // a ball this many times wider than the one it lands on crushes it, however gently
const START = 6; // px of snow already on the tiles when the page first opens
const TALLEST = 52; // the top row, which has room above it
const PACK = 0.72; // snow gets denser when packed into a ball

const radius = (area: number) => Math.min(MAX_R, PACK * Math.sqrt(area / Math.PI));
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** How far the tile's rounded corner drops below its top edge at column x. */
function cornerDrop(x: number, w: number) {
  const d = Math.min(x, w - x);
  if (d >= CORNER) return 0;
  return CORNER - Math.sqrt(CORNER * CORNER - (CORNER - Math.max(3, d)) ** 2);
}

/** The tallest a tile's drift gets: wide mounds and small lumps, different on every tile, rounded off at the ends. */
function drift(w: number, n: number, seed: number, peak: number) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * COL;
    const mounds = 0.72 + 0.2 * Math.sin(x / 41 + seed * 2.1) + 0.04 * Math.sin(x / 17 + seed * 4.3) + 0.04 * Math.sin(x / 8.3 + seed * 5.7);
    const end = clamp((Math.min(x, w - x) - 1) / 26, 0, 1);
    out[i] = peak * mounds * Math.sqrt(1 - (1 - end) ** 2);
  }
  return out;
}

/** The circles a snowball or snowman is made of, bottom to top. */
function circles(b: Ball) {
  const out = [{ x: b.x, y: b.y, r: b.r, seed: b.seed }];
  for (const p of b.man?.upper ?? []) {
    const below = out[out.length - 1];
    out.push({ x: b.x, y: below.y - below.r * 0.8 - p.r * 0.72, r: p.r, seed: p.seed });
  }
  return out;
}

/** Faint grain, so a tall drift doesn't look like flat white paint. */
function makeGrain(g: CanvasRenderingContext2D) {
  const tile = document.createElement("canvas");
  tile.width = tile.height = 96;
  const t = tile.getContext("2d");
  if (!t) return null;
  t.fillStyle = "rgba(148,163,184,0.3)";
  for (let i = 0; i < 170; i++) t.fillRect(Math.random() * 96, Math.random() * 96, 1, 1);
  return g.createPattern(tile, "repeat");
}

/** The drifts as they were when the home page was last left (cleared by a reload). */
let left: { at: number; heights: Float32Array[]; men: { ledge: number; across: number; area: number; seed: number; upper: Part[] }[] } | null = null;

export class SnowField {
  private grid: HTMLElement;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D | null;
  private grain: CanvasPattern | null = null;
  private ledges: Ledge[] = [];
  private balls: Ball[] = [];
  private puffs: Puff[] = [];
  private width = 0;
  private height = 0;
  private dpr = 1;
  private buildSeconds = 90;
  private pointer: { x: number; y: number; t: number; vx: number; vy: number } | null = null;
  private tap: { x: number; y: number } | null = null; // where the last touch began
  private touched: { x: number; y: number } | null = null; // on touch screens, snowmen look at the last touch
  private scoop = 0; // snow swept up but not yet enough for a ball
  private held: Ball | null = null; // picked up with the button down
  private rolling: { ball: Ball; ledge: Ledge } | null = null; // following the pointer along a tile
  private raf = 0;
  private timer = 0;
  private last = 0;
  private stopClick = 0; // time until which the click that ends a grab is ignored
  private calm: boolean;
  private resize: ResizeObserver;
  private off = new AbortController();

  constructor(grid: HTMLElement, canvas: HTMLCanvasElement, buildSeconds: number) {
    this.buildSeconds = buildSeconds;
    this.grid = grid;
    this.canvas = canvas;
    this.g = canvas.getContext("2d");
    if (this.g) this.grain = makeGrain(this.g);
    this.calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.resize = new ResizeObserver(() => {
      this.measure();
      this.draw();
    });
    this.resize.observe(grid);
    this.resize.observe(document.documentElement);
    this.measure();
    this.draw();
    if (this.calm) return; // reduced motion: a settled layer of snow, nothing moves

    const signal = this.off.signal;
    window.addEventListener("pointermove", this.onMove, { signal, passive: true });
    window.addEventListener("pointerdown", this.onDown, { signal });
    window.addEventListener("mousedown", this.onMouseDown, { signal, capture: true });
    window.addEventListener("pointerup", this.release, { signal });
    window.addEventListener("pointercancel", this.release, { signal });
    window.addEventListener("blur", this.release, { signal });
    window.addEventListener("click", this.onClick, { signal, capture: true });
    document.documentElement.addEventListener("pointerleave", this.onLeave, { signal });
    grid.addEventListener("touchstart", this.onTouchStart, { signal, passive: false });
    this.last = performance.now();
    for (const m of left?.men ?? []) {
      const l = this.ledges[m.ledge];
      if (!l) continue;
      const b = this.addBall(l.x + m.across * l.w, 0, m.area);
      b.seed = m.seed;
      b.on = l;
      b.y = this.ground(l, b.x) - b.r;
      b.man = { upper: m.upper, lookX: 0, lookY: 0, pop: 0 };
    }
    this.schedule();
  }

  destroy() {
    if (!this.calm) {
      const men = this.balls.flatMap((b) =>
        b.man && b.on ? [{ ledge: this.ledges.indexOf(b.on), across: (b.x - b.on.x) / b.on.w, area: b.area, seed: b.seed, upper: b.man.upper }] : [],
      );
      left = { at: Date.now(), heights: this.ledges.map((l) => l.h), men };
    }
    this.off.abort();
    this.resize.disconnect();
    cancelAnimationFrame(this.raf);
    window.clearTimeout(this.timer);
    delete this.grid.dataset.grab;
  }

  setBuildSeconds(s: number) {
    this.buildSeconds = s;
  }

  // ---- Layout -------------------------------------------------------------

  /** Fit the canvas to the window's width and the page around the grid, and find the tiles. */
  private measure() {
    const grid = this.grid.getBoundingClientRect();
    const page = (this.grid.closest(".portal-root") ?? document.body).getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const above = clamp(grid.top - page.top, 0, 400); // room to throw upward
    const height = Math.round(above + Math.max(grid.height, page.bottom - grid.top));
    const c = this.canvas;
    c.style.left = `${-grid.left}px`;
    c.style.top = `${-above}px`;
    // Sharp on dense screens, but never a huge canvas on long pages.
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(9e6 / Math.max(1, width * height)));
    if (width !== this.width || height !== this.height || dpr !== this.dpr) {
      this.width = width;
      this.height = height;
      this.dpr = dpr;
      c.style.width = `${width}px`;
      c.style.height = `${height}px`;
      c.width = Math.round(width * dpr);
      c.height = Math.round(height * dpr);
    }
    const old = new Map(this.ledges.map((l) => [l.el, l]));
    const back = this.ledges.length ? null : left; // coming back from an app
    const rects = Array.from(this.grid.querySelectorAll("[data-snow-ledge]"), (el) => ({ el, r: el.getBoundingClientRect() }));
    this.ledges = rects.map(({ el, r }, k) => {
      const n = Math.floor(r.width / COL) + 1;
      // Fill the gap up to the tile above and its bottom padding, never its text or buttons.
      const gaps = rects.filter((o) => o.r.bottom <= r.top + 1 && o.r.left < r.right && o.r.right > r.left).map((o) => r.top - o.r.bottom);
      const small = r.width < 220;
      const peak = gaps.length ? Math.min(...gaps) + (small ? 10 : 14) : small ? 34 : TALLEST;
      const full = drift(r.width, n, k + 1, peak);
      const was = old.get(el);
      let h: Float32Array;
      if (this.calm) h = full.map((v) => (v / peak) * Math.min(peak, LAYER));
      else if (was) h = was.h.length === n ? was.h : full.map((v, i) => Math.min(v, was.h[Math.round((i / n) * (was.h.length - 1))]));
      else if (back?.heights[k]?.length === n) {
        const fell = (LAYER / this.buildSeconds) * ((Date.now() - back.at) / 1000);
        h = back.heights[k].map((v, i) => Math.max(v, Math.min(full[i], v + (full[i] / peak) * fell)));
      } else h = full.map((v) => (v / peak) * START);
      return { el, x: r.left, y: r.top - grid.top + above, w: r.width, h, full, peak };
    });
    // Whatever sits on a tile moves with it.
    for (const b of this.balls) {
      const was = b.on;
      const now = was && this.ledges.find((l) => l.el === was.el);
      if (was && now) {
        b.x = now.x + ((b.x - was.x) / was.w) * now.w;
        b.y += now.y - was.y;
      }
      b.on = now ?? null;
    }
  }

  private point(e: { clientX: number; clientY: number }) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private heightAt(l: Ledge, x: number) {
    return l.h[clamp(Math.round((x - l.x) / COL), 0, l.h.length - 1)];
  }

  // ---- Pointer ------------------------------------------------------------

  private onMove = (e: PointerEvent) => {
    const p = this.point(e);
    const was = this.pointer;
    const dt = was ? Math.max(0.004, (e.timeStamp - was.t) / 1000) : 1;
    if (!was || dt > 0.25) {
      // First sight of the pointer (or it paused): nothing to sweep yet.
      this.pointer = { ...p, t: e.timeStamp, vx: 0, vy: 0 };
      if (!this.held) this.hint(e);
      if (this.held || this.gazing()) this.wake();
      return;
    }
    const mix = 0.5;
    const vx = was.vx * (1 - mix) + ((p.x - was.x) / dt) * mix;
    const vy = was.vy * (1 - mix) + ((p.y - was.y) / dt) * mix;
    this.pointer = { ...p, t: e.timeStamp, vx, vy };
    if (!this.held && e.pointerType !== "touch") {
      // Walk the path in small steps so a fast sweep doesn't skip over anything.
      const len = Math.hypot(p.x - was.x, p.y - was.y);
      const steps = clamp(Math.ceil(len / 6), 1, 80);
      for (let i = 1; i <= steps; i++) {
        this.sweep(was.x + ((p.x - was.x) * i) / steps, was.y + ((p.y - was.y) * i) / steps, vx, vy);
      }
      this.hint(e);
    }
    if (this.held || this.gazing()) this.wake();
  };

  private onLeave = () => {
    this.letGo(0, 0);
    this.pointer = null;
    this.scoop = 0;
    if (this.gazing()) this.wake();
  };

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || e.pointerType === "touch") return;
    this.take(e);
  };

  private onTouchStart = (e: TouchEvent) => {
    this.tap = this.touched = this.point(e.touches[0]);
    if (this.gazing()) this.wake();
    // A finger on a snowball picks it up; anywhere else the page scrolls as usual.
    if (e.touches.length === 1 && this.take({ clientX: e.touches[0].clientX, clientY: e.touches[0].clientY, target: e.target }, true)) {
      e.preventDefault();
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.held || this.nearest(this.point(e), this.onTile(e.target))) e.preventDefault(); // no link dragging or text selection
  };

  private onClick = (e: MouseEvent) => {
    if (performance.now() < this.stopClick) {
      // The end of a grab, not a click on the tile underneath.
      this.stopClick = 0;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // Tapping a drift on a touch screen pops a snowball out of it.
    // Browsers hand a tap that lands just above a tile to the tile's link, so go by
    // where the finger came down, not by what was "clicked".
    const p = this.tap;
    this.tap = null;
    if (!p || (e as PointerEvent).pointerType !== "touch") return;
    if (!this.ledges.some((l) => p.x > l.x && p.x < l.x + l.w && p.y < l.y - 1 && p.y > l.y - this.heightAt(l, p.x) - 8)) return;
    const ball = this.scoopBall(p.x, p.y + 8, 24);
    if (!ball) return;
    e.preventDefault();
    e.stopPropagation();
    ball.vx = (Math.random() - 0.5) * 50;
    ball.vy = -230;
    this.wake();
  };

  private onTile(t: EventTarget | null) {
    return t instanceof Element && !!t.closest("a, button");
  }

  /** The snowball under (or, off the tiles, close to) a point. */
  private nearest(p: { x: number; y: number }, onTile: boolean, touch = false) {
    const slack = touch ? 12 : onTile ? 2 : 14;
    let best: Ball | null = null;
    let bestD = Infinity;
    for (const b of this.balls) {
      const d = Math.min(...circles(b).map((c) => Math.hypot(c.x - p.x, c.y - p.y) - c.r));
      if (d < slack && d < bestD) {
        best = b;
        bestD = d;
      }
    }
    return best;
  }

  /** Pick up the snowball here, or a handful of snow to make one. */
  private take(e: { clientX: number; clientY: number; target: EventTarget | null }, touch = false) {
    const inside = e.target instanceof Node && this.grid.contains(e.target);
    const onTile = this.onTile(e.target);
    if (!inside && onTile) return false; // header buttons and the like
    const p = this.point(e);
    const ball = this.nearest(p, onTile, touch) ?? (touch || onTile ? null : this.scoopBall(p.x, p.y));
    if (!ball) return false;
    this.rolling = null;
    this.held = ball;
    ball.rest = 0;
    ball.on = null;
    this.pointer = { ...p, t: performance.now(), vx: 0, vy: 0 };
    this.grid.dataset.grab = "held";
    if (touch) this.followTouch();
    this.wake();
    return true;
  }

  /** A held touch: pointer events stop once the page's own scroll is prevented on some browsers, so follow the touch itself. */
  private followTouch() {
    const stop = new AbortController();
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      const was = this.pointer;
      if (!t || !this.held) return;
      e.preventDefault();
      const p = this.point(t);
      const dt = was ? Math.max(0.004, (e.timeStamp - was.t) / 1000) : 1;
      this.pointer = {
        ...p,
        t: e.timeStamp,
        vx: was ? (was.vx + (p.x - was.x) / dt) / 2 : 0,
        vy: was ? (was.vy + (p.y - was.y) / dt) / 2 : 0,
      };
      this.wake();
    };
    const end = () => {
      stop.abort();
      this.release();
      this.pointer = null;
    };
    const signal = AbortSignal.any([stop.signal, this.off.signal]);
    window.addEventListener("touchmove", move, { signal, passive: false });
    window.addEventListener("touchend", end, { signal });
    window.addEventListener("touchcancel", end, { signal });
  }

  private release = () => {
    const b = this.held;
    if (!b) return;
    this.held = null;
    delete this.grid.dataset.grab;
    this.stopClick = performance.now() + 80;
    const p = this.pointer;
    const fresh = p && performance.now() - p.t < 90; // held still before letting go: just drop it
    const speed = fresh ? Math.hypot(p.vx, p.vy) : 0;
    const k = speed > 1500 ? 1500 / speed : 1;
    b.vx = fresh ? p.vx * k : 0;
    b.vy = fresh ? p.vy * k : 0;
    // Let go just over another snowball: set it down gently so they stack.
    if (speed < 500 && this.balls.some((o) => o !== b && o.on && this.stacks(b, o, 14))) b.vx = b.vy = 0;
    this.wake();
  };

  /** Show a grabbing hand where a press would pick something up. */
  private hint(e: PointerEvent) {
    if (e.pointerType === "touch") return;
    const near = this.pointer && this.nearest(this.pointer, this.onTile(e.target));
    if (near) this.grid.dataset.grab = "near";
    else delete this.grid.dataset.grab;
  }

  // ---- Snow ---------------------------------------------------------------

  /** Cut a round hole into the drifts and return how much snow came out. */
  private carve(x: number, y: number, r: number) {
    let got = 0;
    for (const l of this.ledges) {
      if (x < l.x - r || x > l.x + l.w + r || y < l.y - TALLEST - 10 - r || y > l.y + r) continue;
      const from = Math.max(0, Math.ceil((x - r - l.x) / COL));
      const to = Math.min(l.h.length - 1, Math.floor((x + r - l.x) / COL));
      for (let i = from; i <= to; i++) {
        const dx = l.x + i * COL - x;
        const floor = Math.max(0, l.y - (y + Math.sqrt(Math.max(0, r * r - dx * dx))));
        if (l.h[i] <= floor || l.y - l.h[i] > y + r) continue;
        got += (l.h[i] - floor) * COL;
        l.h[i] = floor;
      }
    }
    return got;
  }

  /** Put snow back on a ledge, spread around x. */
  private deposit(l: Ledge, x: number, area: number, spread: number) {
    let sum = 0;
    const w = (i: number) => Math.exp(-(((l.x + i * COL - x) / spread) ** 2)) * Math.min(1, l.full[i] / 5);
    for (let i = 0; i < l.h.length; i++) sum += w(i);
    if (sum < 0.01) return;
    for (let i = 0; i < l.h.length; i++) l.h[i] = Math.min(l.full[i] + 7, l.h[i] + (area * w(i)) / sum / COL);
  }

  private addBall(x: number, y: number, area: number) {
    if (this.balls.length >= MAX_BALLS) {
      const spare = (b: Ball) => b !== this.held && b !== this.rolling?.ball;
      const loose = this.balls.findIndex((b) => spare(b) && !b.man);
      const i = loose >= 0 ? loose : this.balls.findIndex(spare);
      this.burst(this.balls[i], 0.4);
      this.balls.splice(i, 1);
    }
    const b: Ball = { x, y, vx: 0, vy: 0, r: radius(area), area, angle: 0, still: 0, rest: 0, seed: Math.random() * 6, on: null, man: null };
    this.balls.push(b);
    return b;
  }

  private scoopBall(x: number, y: number, reach = 16) {
    const area = this.carve(x, y, reach);
    if (area < MIN_AREA / 2) return null;
    this.powder(x, y, 5, 60);
    return this.addBall(x, y, area);
  }

  /** The pointer passing through one point: rolls snow along the tile it is next to, and bats at balls in the air. */
  private sweep(x: number, y: number, vx: number, vy: number) {
    const roll = this.rolling;
    if (roll && !this.beside(roll.ledge, x, y)) this.letGo(vx, x);
    // Only sideways movement rolls snow, so crossing a drift to reach a tile leaves it alone.
    if (Math.abs(vx) > 5 && Math.abs(vx) > Math.abs(vy) * 0.8) this.roll(x, y, vx);
    this.bat(x, y, vx, vy);
  }

  private beside(l: Ledge, x: number, y: number) {
    return x > l.x - 10 && x < l.x + l.w + 10 && y > l.y - this.heightAt(l, x) - REACH_UP && y < l.y + REACH_DOWN;
  }

  private roll(x: number, y: number, vx: number) {
    if (!this.rolling) {
      const l = this.ledges.find((c) => this.beside(c, x, y));
      if (!l) return;
      const ball = this.balls.find((b) => !b.man && Math.abs(b.x - x) < b.r + 8 && this.under(b, 6) === l);
      if (ball) this.rolling = { ball, ledge: l };
      else {
        this.scoop += this.clear(l, x - 5, x + 5);
        this.wake();
        if (this.scoop < MIN_AREA) return;
        this.rolling = { ball: this.addBall(x, l.y - 5, this.scoop), ledge: l };
        this.scoop = 0;
      }
    }
    const { ball, ledge } = this.rolling;
    const from = ball.x;
    const man = this.balls.find((b) => b.man && b.on === ledge && Math.abs(b.x - x) < b.r + ball.r);
    if (man) {
      // A snowman stands in the way: the ball stops against it.
      ball.x = man.x + (from < man.x ? -1 : 1) * (man.r + ball.r);
      ball.on = null;
      this.letGo(0, x);
      return;
    }
    ball.x = x;
    ball.angle += (x - from) / ball.r;
    ball.still = ball.rest = 0;
    const got = this.clear(ledge, Math.min(from, x) - ball.r * 0.4, Math.max(from, x) + ball.r * 0.4);
    if (got > 0) {
      this.grow(ball, got);
      if (Math.random() < 0.12) this.powder(x - Math.sign(vx) * ball.r, ledge.y - 5, 1, 70); // crumbs
    }
    ball.y = this.ground(ledge, x) - ball.r;
    if (x < ledge.x + 2 || x > ledge.x + ledge.w - 2) this.letGo(vx, x);
    this.wake();
  }

  /** Stop rolling: the ball stays where it is, or tumbles off if the pointer took it past the end. */
  private letGo(vx: number, x: number) {
    const roll = this.rolling;
    if (!roll) return;
    this.rolling = null;
    const { ball, ledge } = roll;
    const side = x <= ledge.x + 2 ? -1 : x >= ledge.x + ledge.w - 2 ? 1 : 0;
    ball.still = 0;
    if (side && vx * side > 0) {
      ball.x = side < 0 ? ledge.x - 1 : ledge.x + ledge.w + 1;
      ball.vx = side * clamp(Math.abs(vx) * 0.6, 80, 480);
      ball.vy = -50;
    } else ball.vx = clamp(vx * 0.15, -60, 60);
    this.wake();
  }

  /** Sweep a stretch of a ledge down to a thin layer (or `down` px) and return how much snow came off. */
  private clear(l: Ledge, from: number, to: number, down = SWEPT) {
    let got = 0;
    const last = Math.min(l.h.length - 1, Math.floor((to - l.x) / COL));
    for (let i = Math.max(0, Math.ceil((from - l.x) / COL)); i <= last; i++) {
      if (l.h[i] <= down) continue;
      got += (l.h[i] - down) * COL;
      l.h[i] = down;
    }
    return got;
  }

  /** Height a ball rests at on a ledge. */
  private ground(l: Ledge, x: number) {
    const h = this.heightAt(l, x);
    return l.y + cornerDrop(x - l.x, l.w) - Math.max(h * 0.45, h - 6); // it sinks in a little
  }

  /** Balls in the air bounce off the pointer. */
  private bat(x: number, y: number, vx: number, vy: number) {
    const speed = Math.hypot(vx, vy);
    if (speed < 5) return;
    for (const b of this.balls) {
      if (b === this.rolling?.ball) continue;
      const dx = b.x - x;
      const dy = b.y - y;
      const d = Math.hypot(dx, dy) || 0.01;
      if (d > b.r + 3 || this.under(b, 6)) continue;
      const push = Math.min(600, speed) * Math.max(0, (dx * vx + dy * vy) / (d * speed));
      const now = (b.vx * dx + b.vy * dy) / d;
      if (push <= now) continue;
      b.vx += ((push - now) * dx) / d;
      b.vy += ((push - now) * dy) / d;
      this.wake();
    }
  }

  private grow(b: Ball, area: number) {
    if (b.man) return;
    b.area = Math.min(b.area + area, Math.PI * (MAX_R / PACK) ** 2);
    b.r = radius(b.area);
  }

  private powder(x: number, y: number, n: number, speed: number, size = 1) {
    for (let i = 0; i < n && this.puffs.length < 260; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random() * 0.9);
      const max = 0.35 + Math.random() * 0.5;
      this.puffs.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.4, r: (0.8 + Math.random() * 1.8) * size, life: max, max });
    }
  }

  /** A snowball falls apart: powder in the air, the rest onto the ledge below it, if it was on one. */
  private burst(b: Ball, force: number, l?: Ledge) {
    this.powder(b.x, b.y, Math.round(6 + b.r * 1.6 * force), 60 + 170 * force);
    for (const c of circles(b).slice(1)) this.powder(c.x, c.y, Math.round(6 + c.r * 1.6 * force), 60 + 170 * force);
    const under = l ?? this.under(b, 6);
    if (under) this.deposit(under, b.x, b.area * 0.6, b.r * 2);
  }

  private under(b: Ball, slack: number) {
    return this.ledges.find((l) => b.x >= l.x && b.x <= l.x + l.w && Math.abs(b.y + b.r - this.ground(l, b.x)) < slack + 4);
  }

  // ---- Motion -------------------------------------------------------------

  private step(dt: number) {
    for (let n = this.balls.length - 1; n >= 0; n--) {
      const b = this.balls[n];
      if (b === this.held) {
        const p = this.pointer;
        if (p) {
          b.angle += (p.x - b.x) * 0.02;
          b.x += (p.x - b.x) * Math.min(1, dt * 30);
          b.y += (p.y - b.y) * Math.min(1, dt * 30);
        }
        b.vx = b.vy = 0;
        const got = b.man ? 0 : this.carve(b.x, b.y, b.r); // dragging it through snow packs more on
        if (got > 0) this.grow(b, got);
        continue;
      }
      if (b === this.rolling?.ball) {
        b.vx = b.vy = 0; // placed by the pointer
        b.still += dt;
        continue;
      }
      if (b.still > 0.4) {
        b.vx = b.vy = 0; // asleep until something touches it
        continue;
      }
      const bottom = b.y + b.r;
      b.vy += GRAVITY * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < b.r || b.x > this.width - b.r) {
        b.x = clamp(b.x, b.r, this.width - b.r);
        b.vx *= -0.4;
      }
      if (b.y - b.r > this.height) {
        this.balls.splice(n, 1);
        continue;
      }
      let grounded = false;
      if (b.vy >= 0) {
        for (const l of this.ledges) {
          if (b.x < l.x || b.x > l.x + l.w) continue;
          let ground = this.ground(l, b.x);
          // Tiles hold a ball only when it comes from above; otherwise it passes in front.
          const edgeY = l.y + cornerDrop(b.x - l.x, l.w);
          if (b.y + b.r < ground || bottom > edgeY + 7) continue;
          if (bottom > ground + 7) {
            // Ran into the side of a drift: it digs in, packs some on and slows down.
            this.grow(b, this.clear(l, b.x - b.r * 0.5, b.x + b.r * 0.5, Math.max(SWEPT, edgeY - bottom)));
            b.vx *= 0.8;
            ground = this.ground(l, b.x);
          }
          if (b.vy > BURST_SPEED) {
            this.burst(b, 1, l);
            this.balls.splice(n, 1);
            grounded = true;
            break;
          }
          if (b.vy > 160) this.powder(b.x, ground, 4, 50);
          b.y = ground - b.r;
          b.vy = b.vy > 90 ? -b.vy * 0.28 : 0;
          grounded = true;
          b.on = l;
          // Rounded ends let it roll off; otherwise snow slows it down.
          const edge = Math.min(b.x - l.x, l.x + l.w - b.x);
          if (edge < 7) b.vx += (b.x < l.x + l.w / 2 ? -1 : 1) * 260 * dt;
          b.vx *= Math.exp(-2.5 * dt);
          b.angle += (b.vx * dt) / b.r;
          if (Math.abs(b.vx) > 12) this.gather(b, l);
          break;
        }
      } else b.angle += (b.vx * dt) / b.r / 2;
      if (!grounded) b.on = null;
      if (grounded && Math.hypot(b.vx, b.vy) < 7) b.still += dt;
      else b.still = 0;
    }
    this.collide();
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.puffs.splice(i, 1);
        continue;
      }
      p.vx *= Math.exp(-2.5 * dt);
      p.vy = p.vy * Math.exp(-2.5 * dt) + 260 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  /** A rolling ball picks up the snow under it and leaves a track. */
  private gather(b: Ball, l: Ledge) {
    if (b.r >= MAX_R) return;
    const reach = Math.max(3, b.r * 0.5);
    let got = 0;
    for (let i = Math.max(0, Math.ceil((b.x - reach - l.x) / COL)); i < l.h.length && l.x + i * COL <= b.x + reach; i++) {
      if (l.h[i] <= SWEPT + 2) continue;
      const take = Math.min(0.6, (l.h[i] - SWEPT - 2) * 0.12);
      l.h[i] -= take;
      got += take * COL;
    }
    if (got > 0) this.grow(b, got);
  }

  private collide() {
    for (let i = 0; i < this.balls.length; i++) {
      for (let j = i + 1; j < this.balls.length; j++) {
        const a = this.balls[i];
        const b = this.balls[j];
        // The lowest ball is the widest, so this rules out most pairs.
        if (Math.abs(b.x - a.x) >= a.r + b.r) continue;
        if (a === this.held || b === this.held) continue; // carried in front of the others
        const touch = this.touch(a, b);
        if (!touch) continue;
        if (this.crush(a, b) || this.crush(b, a) || this.knock(a, b) || this.knock(b, a) || this.stack(a, b)) return;
        const { dx, dy, reach } = touch;
        const d = Math.hypot(dx, dy) || 0.01;
        const nx = dx / d;
        const ny = dy / d;
        const fixedA = !!a.man || a === this.rolling?.ball;
        const fixedB = !!b.man || b === this.rolling?.ball;
        const ma = fixedA ? 0 : fixedB ? 1 : b.area / (a.area + b.area);
        const mb = fixedB ? 0 : 1 - ma;
        const over = reach - d;
        a.x -= nx * over * ma;
        a.y -= ny * over * ma;
        b.x += nx * over * mb;
        b.y += ny * over * mb;
        const hit = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (hit > 0) {
          a.vx -= nx * hit * 1.25 * ma;
          a.vy -= ny * hit * 1.25 * ma;
          b.vx += nx * hit * 1.25 * mb;
          b.vy += ny * hit * 1.25 * mb;
          if (hit > 250) this.powder(a.x + nx * a.r, a.y + ny * a.r, 6, 80);
        }
        // Only a real bump wakes sleeping balls, so a heap can settle.
        if (hit > 20 || over > 0.5) a.still = b.still = 0;
      }
    }
  }

  /** Where two snowballs or snowmen overlap, if they do. */
  private touch(a: Ball, b: Ball) {
    for (const p of circles(a)) {
      for (const q of circles(b)) {
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const reach = p.r + q.r;
        if (dx * dx + dy * dy < reach * reach) return { dx, dy, reach };
      }
    }
    return null;
  }

  /** Is `top` sitting on (or within `gap` px above) `low`, close enough to the middle to stay there? */
  private stacks(top: Ball, low: Ball, gap: number) {
    if (top.man || (low.man && low.man.upper.length > 1) || Math.min(top.r, low.r) < 5) return false;
    const parts = circles(low);
    const c = parts[parts.length - 1];
    return Math.abs(top.x - c.x) < Math.max(c.r, top.r) * 0.65 && top.y < c.y - c.r * 0.25 && top.y > c.y - c.r - top.r - gap;
  }

  /** A ball coming down on a much smaller one, or heavily on a snowman, squashes it back into snow and falls apart itself. */
  private crush(top: Ball, low: Ball) {
    if (top.man || top.on || !low.on || top.vy < 0 || top === this.rolling?.ball || low === this.rolling?.ball) return false;
    const parts = circles(low);
    const c = parts[parts.length - 1];
    if (Math.abs(top.x - c.x) > Math.max(c.r, top.r) * 0.65 || top.y > c.y - c.r * 0.25) return false;
    const upper = low.man?.upper ?? [];
    const size = low.area + upper.reduce((sum, p) => sum + p.area, 0);
    const all = !!low.man && (top.vy * top.area) / size >= SMASH;
    if (!all && top.r < c.r * CRUSH_WIDTH) return false;
    // From the head down, up to the first ball that is big enough to hold.
    const holds = all ? -1 : parts.findLastIndex((p) => top.r < p.r * CRUSH_WIDTH);
    const gone = parts.slice(holds + 1);
    const lost = [low, ...upper].slice(holds + 1).reduce((sum, p) => sum + p.area, 0);
    for (const p of gone) this.powder(p.x, p.y, Math.round(8 + p.r), 150, 1.6);
    this.deposit(low.on, low.x, lost * 0.6, top.r * 1.5);
    this.burst(top, 1, low.on);
    this.balls = this.balls.filter((b) => b !== top && (b !== low || gone.length < parts.length));
    if (gone.length < parts.length) {
      upper.splice(holds);
      if (!upper.length) low.man = null;
      low.still = low.rest = 0;
    }
    return true;
  }

  /** A ball dropped on a resting one turns the two into a snowman; a third makes it taller. */
  private stack(a: Ball, b: Ball) {
    const [top, low] = a.y < b.y ? [a, b] : [b, a];
    if (top === this.rolling?.ball || low === this.rolling?.ball) return false;
    if (!low.on || top.on || top.vy < 0 || Math.abs(low.vx) > 40 || Math.hypot(top.vx, top.vy) > 650) return false;
    if (!this.stacks(top, low, 2)) return false;
    // Biggest at the bottom, whichever way round they were stacked.
    const parts: Part[] = [low, ...(low.man?.upper ?? []), top].map(({ r, area, seed }) => ({ r, area, seed })).sort((p, q) => q.r - p.r);
    const [body, ...upper] = parts;
    Object.assign(low, body);
    low.y = this.ground(low.on, low.x) - low.r;
    low.vx = low.vy = low.angle = low.still = low.rest = 0;
    low.man = { upper, lookX: low.man?.lookX ?? 0, lookY: low.man?.lookY ?? 0, pop: 1 };
    this.balls.splice(this.balls.indexOf(top), 1);
    const head = circles(low)[1];
    this.powder(low.x, head.y + head.r * 0.8, 8, 60);
    return true;
  }

  /** A hard throw at a snowman sends its head flying; one that is also big smashes the whole snowman. */
  private knock(m: Ball, o: Ball) {
    if (!m.man || o.man || o === this.rolling?.ball || Math.hypot(o.vx, o.vy) < KNOCK_SPEED) return false;
    const size = m.area + m.man.upper.reduce((sum, p) => sum + p.area, 0);
    if ((Math.hypot(o.vx, o.vy) * o.area) / size >= SMASH) {
      for (const c of circles(m)) this.powder(c.x, c.y, 12, 260, 2.6); // chunks, flying the way the ball was going
      for (const p of this.puffs.slice(-12 * (m.man.upper.length + 1))) p.vx += o.vx * 0.35;
      if (m.on) this.deposit(m.on, m.x, size * 0.3, m.r * 3);
      this.burst(m, 1.4);
      this.burst(o, 1);
      this.balls = this.balls.filter((b) => b !== m && b !== o);
      return true;
    }
    const parts = circles(m);
    const at = parts[parts.length - 1];
    const head = m.man.upper.pop();
    if (!head) return false;
    if (!m.man.upper.length) m.man = null;
    m.still = m.rest = 0;
    this.powder(at.x, at.y + at.r * 0.6, 14, 130);
    const b = this.addBall(at.x, at.y, head.area);
    b.seed = head.seed;
    b.vx = o.vx * 0.7;
    b.vy = Math.min(-160, o.vy * 0.5);
    o.vx *= -0.2;
    o.vy *= 0.4;
    // Clear of each other, so they don't stack straight back together.
    o.x = at.x - Math.sign(b.vx || 1) * (o.r + b.r + 2);
    return true;
  }

  /** Where a snowman wants to look: at the pointer, or straight ahead when there is none. */
  private gaze(b: Ball) {
    const p = this.pointer ?? this.touched;
    if (!p) return { x: 0, y: 0 };
    const parts = circles(b);
    const head = parts[parts.length - 1];
    const dx = p.x - head.x;
    const dy = p.y - head.y;
    const d = Math.hypot(dx, dy) + head.r * 2; // nearly straight ahead when the pointer is on its face
    return { x: dx / d, y: dy / d };
  }

  /** Is any snowman still turning its head, or bouncing from being made? */
  private gazing() {
    return this.balls.some((b) => {
      if (!b.man) return false;
      const to = this.gaze(b);
      return b.man.pop > 0 || Math.abs(to.x - b.man.lookX) + Math.abs(to.y - b.man.lookY) > 0.02;
    });
  }

  private turnHeads(dt: number) {
    const k = 1 - Math.exp(-9 * dt);
    for (const b of this.balls) {
      if (!b.man) continue;
      const to = this.gaze(b);
      b.man.lookX += (to.x - b.man.lookX) * k;
      b.man.lookY += (to.y - b.man.lookY) * k;
      b.man.pop = Math.max(0, b.man.pop - dt * 2.2);
    }
  }

  /** Snow falling onto the tiles, steep edges sliding, and old snowballs melting. */
  private settle(dt: number) {
    const fell = (LAYER / this.buildSeconds) * dt;
    for (const l of this.ledges) {
      const { h, full } = l;
      for (let i = 0; i < h.length; i++) {
        if (h[i] < full[i]) h[i] = Math.min(full[i], h[i] + (full[i] / l.peak) * fell);
      }
      const slide = Math.min(0.4, dt * 3);
      for (let i = 1; i < h.length; i++) {
        const diff = h[i] - h[i - 1];
        // The rounded ends stay steep; elsewhere snow slides to a gentler slope.
        const extra = Math.abs(diff) - (i < 10 || i > h.length - 10 ? 14 : 3.2);
        if (extra <= 0) continue;
        const move = (Math.sign(diff) * extra * slide) / 2;
        h[i] -= move;
        h[i - 1] += move;
      }
    }
    for (let n = this.balls.length - 1; n >= 0; n--) {
      const b = this.balls[n];
      if (b === this.held || b === this.rolling?.ball || b.still <= 0.4) continue;
      if (b.on) b.y = this.ground(b.on, b.x) - b.r; // rides up as the snow under it grows
      if (b.man) continue; // snowmen stay
      b.rest += dt;
      if (b.rest < MELT_AFTER) continue;
      const lost = Math.min(b.area, dt * 60);
      const l = this.under(b, 8);
      if (l) this.deposit(l, b.x, lost * 0.6, b.r * 2);
      const r = b.r;
      b.area -= lost;
      b.r = radius(b.area);
      b.y += r - b.r;
      if (b.r < 2) this.balls.splice(n, 1);
    }
  }

  private moving() {
    return !!this.held || this.puffs.length > 0 || this.balls.some((b) => b.still <= 0.4) || this.gazing();
  }

  private wake() {
    for (const b of this.balls) if (b === this.held || b.vx || b.vy) b.still = 0;
    if (this.raf) return;
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.raf = requestAnimationFrame(this.frame);
  }

  private schedule() {
    if (this.moving()) this.raf = requestAnimationFrame(this.frame);
    else this.timer = window.setTimeout(() => (this.raf = requestAnimationFrame(this.frame)), 250);
  }

  private frame = (now: number) => {
    this.raf = 0;
    const gone = clamp((now - this.last) / 1000, 0, 2);
    this.last = now;
    this.settle(gone);
    const dt = Math.min(gone, 1 / 25);
    const steps = Math.max(1, Math.ceil(dt * 120));
    if (this.moving()) for (let i = 0; i < steps; i++) this.step(dt / steps);
    this.turnHeads(dt);
    this.draw();
    this.schedule();
  };

  // ---- Drawing ------------------------------------------------------------

  private draw() {
    const g = this.g;
    if (!g) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.width, this.height);
    for (const l of this.ledges) {
      this.drawDrift(g, l, 1.6, "#b6c4d6");
      this.drawDrift(g, l, 0, "#f8fafc");
    }
    for (const b of this.balls) {
      if (b.man) this.drawSnowman(g, b, b.man);
      else this.drawBall(g, b);
    }
    for (const p of this.puffs) {
      g.globalAlpha = Math.min(1, (p.life / p.max) * 1.4);
      g.fillStyle = "#f8fafc";
      g.strokeStyle = "rgba(148,163,184,0.5)";
      g.lineWidth = 0.5;
      g.beginPath();
      g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  /** `shade` draws the same shape a little lower, as the drift's shaded underside. */
  private drawDrift(g: CanvasRenderingContext2D, l: Ledge, shade: number, color: string) {
    const n = l.h.length;
    const base = (i: number) => l.y + cornerDrop(i * COL, l.w) + shade;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(l.x, base(0) - l.h[0]);
    for (let i = 1; i < n; i++) {
      // Curve through the midpoints for a soft outline.
      const x = l.x + i * COL;
      const y = base(i) - l.h[i];
      const px = x - COL;
      const py = base(i - 1) - l.h[i - 1];
      g.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
    }
    for (let i = n - 1; i >= 0; i--) g.lineTo(l.x + i * COL, base(i) + Math.min(2, l.h[i] * 0.4) - (l.h[i] < 0.3 ? shade : 0));
    g.closePath();
    g.fill();
    if (!shade && this.grain) {
      g.fillStyle = this.grain;
      g.fill();
    }
  }

  private drawSnowman(g: CanvasRenderingContext2D, b: Ball, man: Snowman) {
    const parts = circles(b);
    const head = parts[parts.length - 1];
    const chest = parts[parts.length - 2];
    const foot = b.y + b.r;
    g.save();
    if (man.pop > 0) {
      // A quick squash and stretch when it comes to life.
      const s = 0.16 * Math.sin(man.pop * Math.PI * 3) * man.pop;
      g.translate(b.x, foot);
      g.scale(1 + s, 1 - s);
      g.translate(-b.x, -foot);
    }
    // Twig arms, behind the body; the one on the pointer's side lifts a little.
    g.strokeStyle = "#7a5230";
    g.lineCap = "round";
    for (const side of [-1, 1]) {
      const lift = 0.35 + 0.3 * Math.max(0, side * man.lookX);
      const x0 = chest.x + side * chest.r * 0.8;
      const y0 = chest.y - chest.r * 0.2;
      const x1 = x0 + side * chest.r * 0.75;
      const y1 = y0 - chest.r * lift;
      g.lineWidth = Math.max(1.2, chest.r * 0.1);
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.moveTo(x0 + (x1 - x0) * 0.65, y0 + (y1 - y0) * 0.65);
      g.lineTo(x1 - side * chest.r * 0.05, y1 - chest.r * 0.25);
      g.stroke();
    }
    for (const c of parts) this.drawBall(g, { ...c, angle: 0 });
    // The face slides across the head toward where it looks.
    const { lookX: lx, lookY: ly } = man;
    const r = head.r;
    const fx = head.x + lx * r * 0.36;
    const fy = head.y + ly * r * 0.32 - r * 0.05;
    g.fillStyle = "#1e293b";
    for (const side of [-1, 1]) {
      g.beginPath();
      g.arc(fx + side * r * 0.3, fy - r * 0.2, Math.max(1, r * 0.1), 0, Math.PI * 2);
      g.fill();
    }
    // Carrot: pointing at you it's a round dot, to the side it's long.
    const nx = fx + lx * r * 0.12;
    const ny = fy + r * 0.12;
    const len = Math.hypot(lx, ly);
    const w = Math.max(1.4, r * 0.15);
    g.fillStyle = "#f0803c";
    g.beginPath();
    g.arc(nx, ny, w, 0, Math.PI * 2);
    g.fill();
    if (len > 0.05) {
      const ux = lx / len;
      const uy = ly / len;
      g.beginPath();
      g.moveTo(nx - uy * w, ny + ux * w);
      g.lineTo(nx + lx * r * 0.85, ny + ly * r * 0.85);
      g.lineTo(nx + uy * w, ny - ux * w);
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  private drawBall(g: CanvasRenderingContext2D, b: Pick<Ball, "x" | "y" | "r" | "seed" | "angle">) {
    const { x, y, r } = b;
    const light = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    light.addColorStop(0, "#ffffff");
    light.addColorStop(0.7, "#f1f5f9");
    light.addColorStop(1, "#cbd5e1");
    g.fillStyle = light;
    g.strokeStyle = "rgba(100,116,139,0.45)";
    g.lineWidth = 0.8;
    // Slightly lumpy, and the lumps and dents turn with the ball so you can see it roll.
    g.beginPath();
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const lump = r * (0.97 + 0.04 * Math.sin(a * 3 + b.seed) + 0.025 * Math.sin(a * 5 + b.seed * 3));
      g.lineTo(x + Math.cos(a + b.angle) * lump, y + Math.sin(a + b.angle) * lump);
    }
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = "rgba(148,163,184,0.18)";
    for (let i = 0; i < 4; i++) {
      const a = b.angle + b.seed + i * 1.9;
      const d = r * (0.35 + 0.12 * i);
      g.beginPath();
      g.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, Math.max(0.6, r * (0.15 - 0.02 * i)), 0, Math.PI * 2);
      g.fill();
    }
  }
}
