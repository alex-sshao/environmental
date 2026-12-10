// Scroll-driven page: every fade, reveal and diagram is a function of scroll
// position, so scrolling further plays more of it and scrolling back rewinds.

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ramp = (v, from, to) => clamp((v - from) / (to - from)); // 0..1 between from and to
const ease = (t) => t * t * (3 - 2 * t);                        // smoothstep
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- back-diffusion: full-screen illustrated canvas ----------
// Three scroll-driven stages drawn in SVG:
//   1. dumping   (a 0.04-0.30): drum tips, sludge pours, puddle spreads, blobs sink into sand + clay
//   2. cleanup   (a 0.42-0.60): a broom sweeps across, wiping the puddle and the groundwater blobs
//   3. back diffusion (a 0.72-0.94): half of the trapped blobs wobble back out of the clay
const diffusion = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const fig = document.getElementById("diffusion");
  const svg = document.getElementById("diff-svg");
  const notes = [...fig.querySelectorAll(".note")];
  const buttons = [...fig.querySelectorAll(".steps button")];

  const el = (tag, attrs = {}, parent = svg) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    parent.appendChild(e);
    return e;
  };
  const set = (e, attrs) => { for (const k in attrs) e.setAttribute(k, attrs[k]); };

  // ----- drawing (back to front) -----
  // torn-paper strata are real shapes (a jagged top edge + an offset shadow), not
  // live SVG filters: filters on full-screen layers re-render every frame and
  // made the playback drop to a few frames
  const sandShadow = el("path", { class: "torn-shadow" });
  const sand = el("path", { class: "sand" });
  const clayShadow = el("path", { class: "torn-shadow" });
  const clay = el("path", { class: "clay" });
  const flows = [0, 1].map(() => el("path", { class: "flow" }));
  const ground = el("line", { class: "ground" });
  const lblSandBg = el("rect", { class: "lbl-bg" });
  const lblClayBg = el("rect", { class: "lbl-bg" });
  const lblSand = el("text", { class: "lbl" }); lblSand.textContent = "sand & groundwater";
  const lblClay = el("text", { class: "lbl" }); lblClay.textContent = "clay layer";
  const blobG = el("g");
  const puddle = el("ellipse", { class: "sludge" });
  const streamG = el("g");
  const streamOut = el("line", { class: "stream-out" }, streamG);   // paper halo so it reads on the dark sky
  const stream = el("line", { class: "stream" }, streamG);

  // hand-drawn pieces (drawings.js, traced from images/waste.svg + images/broom.svg)
  const drawPiece = (art, parent) => {
    for (const d of art.light) el("path", { d, class: "art-light" }, parent);
    for (const d of art.dark) el("path", { d, class: "art-dark" }, parent);
  };

  // drum: its ink spans x 44-568, y 44-713 of the drawing; fitted into a 34 x DRUM_H local box.
  // The opening at the top is centred near (330, 105) in the drawing.
  const DRUM_K = 34 / 524, DRUM_H = 669 * DRUM_K;
  const DRUM_MX = (330 - 44) * DRUM_K, DRUM_MY = (105 - 44) * DRUM_K;
  const drum = el("g", { class: "drum" });
  drawPiece(DRAWINGS.drum, el("g", { transform: `scale(${DRUM_K}) translate(-44 -44)` }, drum));

  const broomPos = el("g", { class: "broom" });            // positioned + scaled
  const swishes = [
    el("path", { class: "swish", d: "M-30 -6 q -12 -8 -26 -3" }, broomPos),
    el("path", { class: "swish", d: "M-28 -1 q -14 -2 -30 3" }, broomPos),
  ];
  const broomRot = el("g", {}, broomPos);                  // wiggles around the bristle tips
  // broom: bristle tips centred at (240, 820) in the drawing, handle top at y 51. Mirrored so
  // the handle trails behind as it sweeps left-to-right; ~100 local units tall.
  const BROOM_K = 100 / 769;
  drawPiece(DRAWINGS.broom, el("g", { transform: `scale(${-BROOM_K} ${BROOM_K}) translate(-240 -820)` }, broomRot));

  // ----- blobs -----
  let seed = 7;                                            // same layout every load
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const r = (a, b) => a + rnd() * (b - a);

  const water = Array.from({ length: 44 }, () => ({
    spread: r(-1, 1), u: r(0.28, 0.72), v: r(0.08, 0.92), drop: r(0.12, 0.22),
  }));
  const trapped = Array.from({ length: 30 }, () => {
    const u = r(0.32, 0.62);
    return { spread: r(-1, 1), u, v: r(0.12, 0.88), drop: r(0.15, 0.24),
             ou: u + r(0.06, 0.3), ov: r(0.1, 0.9), leak: r(0.72, 0.84), wob: r(0, 6.28) };
  });
  const mk = () => el("path", { class: "blob" }, blobG);
  const waterEls = water.map(mk), trappedEls = trapped.map(mk);

  // hand-drawn shapes, from their own seeded generator so the blob layout above never changes
  let seed2 = 11;
  const rnd2 = () => ((seed2 = (seed2 * 16807) % 2147483647) / 2147483647);
  // rectangle whose top edge is torn: small jagged steps with the odd bigger rip
  const tornPath = (x, y, w, h) => {
    let d = `M${x} ${y + h} L${x} ${y}`;
    for (let px = x; px < x + w; px += 6 + rnd2() * 10) {
      const rip = rnd2() < 0.12 ? 5 + rnd2() * 4 : rnd2() * 4;
      d += ` L${px.toFixed(1)} ${(y + (rnd2() < 0.5 ? -rip : rip)).toFixed(1)}`;
    }
    return d + ` L${x + w} ${y} L${x + w} ${y + h} Z`;
  };
  // ink blob: a lumpy circle of radius rad
  const blobPath = (rad) => {
    const n = 7, pts = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2, k = rad * (0.82 + rnd2() * 0.36);
      pts.push([Math.cos(t) * k, Math.sin(t) * k]);
    }
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    let m = mid(pts[n - 1], pts[0]);
    let d = `M${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
    for (let i = 0; i < n; i++) {                 // smooth curve through the midpoints
      m = mid(pts[i], pts[(i + 1) % n]);
      d += ` Q${pts[i][0].toFixed(1)} ${pts[i][1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
    }
    return d + "Z";
  };

  // ----- layout: everything sized to the canvas -----
  const GROUND = 0.36, CLAY = 0.7;
  let W = 0, H = 0, gy = 0, cy = 0, s = 1, bs = 1, pcx = 0, drumX = 0;
  const BROOM_H = 106;                 // broom height in local units (bristle tips up to handle end + stroke)
  const BROOM_R = 25, BROOM_L = 62;    // how far the broom reaches right (bristles) / left (handle + swishes)
  const SWEEP = [0.42, 0.6];           // a-window of the sweep
  const lead = fig.parentElement.querySelector(".lead");
  const noteRow = fig.querySelector(".note-row");
  const layout = () => {
    const box = svg.getBoundingClientRect();   // the drawing itself (on phones the text + notes sit above it)
    if (box.width === W && box.height === H) return;
    W = box.width; H = box.height;
    gy = H * GROUND;
    s = Math.max(1, (H * 0.075) / 30);
    // keep the broom below the heading text: it gets the room between the text and the ground
    bs = s * 1.3;
    if (getComputedStyle(fig).position === "absolute") {          // wide screens: heading + notes hang in the sky
      // the note row hangs in the sky too: keep the ground below it
      gy = Math.min(H * 0.5, Math.max(gy, noteRow.offsetTop + noteRow.offsetHeight + 24));
      const top = lead.offsetTop + lead.offsetHeight + 16;        // bottom of the text + a gap
      const minScale = s * 0.85;
      if (gy - top < BROOM_H * minScale) gy = Math.min(H * 0.5, top + BROOM_H * minScale);  // push ground down a bit
      bs = Math.max(0.5, Math.min(bs, (gy - top) / BROOM_H));
    } else {                                                      // phones: text + notes sit above the drawing
      bs = Math.max(0.5, Math.min(bs, (gy - 8) / BROOM_H));        // just keep the broom inside its sky
    }
    cy = gy + (H - gy) * ((CLAY - GROUND) / (1 - GROUND));       // clay keeps the same share below the ground
    pcx = W * 0.5;                    // puddle centre
    drumX = pcx - (44 + DRUM_H - DRUM_MY) * s;   // tipped drum's mouth ends up just left of the puddle             // tipped drum's mouth ends up just left of the puddle
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    // torn paper strata, overhanging the sides/bottom; each with a shadow underneath
    seed2 = 11;
    const sandD = tornPath(-30, gy, W + 60, cy - gy + 20);
    const clayD = tornPath(-30, cy, W + 60, H - cy + 30);
    set(sand, { d: sandD }); set(sandShadow, { d: sandD, transform: "translate(3 6)" });
    set(clay, { d: clayD }); set(clayShadow, { d: clayD, transform: "translate(3 6)" });
    set(ground, { x1: 0, y1: gy, x2: W, y2: gy });
    set(lblSand, { x: 24, y: gy + 30 });
    set(lblClay, { x: 24, y: cy + 30 });
    [[lblSand, lblSandBg, -1.5], [lblClay, lblClayBg, 1.2]].forEach(([t, bg, rot]) => {   // label scraps
      const b = t.getBBox();
      set(bg, { x: b.x - 10, y: b.y - 6, width: b.width + 20, height: b.height + 12,
                transform: `rotate(${rot} ${b.x} ${b.y})` });
      t.setAttribute("transform", `rotate(${rot} ${b.x} ${b.y})`);
    });
    flows.forEach((f, i) => {         // gentle sine "groundwater" lines
      const y0 = gy + (cy - gy) * (0.3 + 0.4 * i);
      let d = `M0 ${y0}`;
      for (let x = 0; x <= W + 40; x += 40) d += ` Q${x + 20} ${y0 + (i ? -6 : 6)} ${x + 40} ${y0}`;
      f.setAttribute("d", d);
    });
    const rad = Math.max(5, Math.min(11, H * 0.011));
    [...waterEls, ...trappedEls].forEach((c) => c.setAttribute("d", blobPath(rad)));
  };
  const sandXY = (u, v) => [u * W, gy + v * (cy - gy)];
  const clayXY = (u, v) => [u * W, cy + v * (H - cy)];
  const place = (c, x, y, o) => {
    c.setAttribute("transform", `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
    c.setAttribute("opacity", o.toFixed(3));
  };
  const show = (e, o) => { e.setAttribute("opacity", o.toFixed(3)); e.style.display = o < 0.003 ? "none" : ""; };

  const holds = [0.33, 0.66, 0.97];   // where each button scrolls to

  let current = -1;
  const render = (a) => {
    layout();

    // ---- 1. dumping ----
    const tip = ease(ramp(a, 0.04, 0.11));
    const th = (90 * tip * Math.PI) / 180;   // tips onto its side
    set(drum, { transform: `translate(${drumX} ${gy - DRUM_H * s}) scale(${s}) rotate(${(90 * tip).toFixed(2)} 34 ${DRUM_H})` });
    show(drum, 1 - ramp(a, 0.36, 0.42));
    // drum mouth (local DRUM_MX,DRUM_MY) rotated about the bottom-right corner (34,DRUM_H)
    const vx = DRUM_MX - 34, vy = DRUM_MY - DRUM_H;
    const mx = drumX + s * (34 + vx * Math.cos(th) - vy * Math.sin(th));
    const my = gy + s * (vx * Math.sin(th) + vy * Math.cos(th));
    const pour = ramp(a, 0.1, 0.13), stop = ramp(a, 0.19, 0.23);
    const line = { x1: mx, x2: mx, y1: lerp(my, gy, stop), y2: lerp(my, gy, pour) };
    set(stream, { ...line, "stroke-width": 5 * s });
    set(streamOut, { ...line, "stroke-width": 5 * s + 5 });
    show(streamG, pour > 0 && stop < 1 ? 1 : 0);

    // ---- 2. broom sweep ----
    // starts fully off the left edge, ends fully off the right; the stepper plays this
    // window at a constant px/second, so the broom moves at the same speed on any screen
    const sweep = ramp(a, SWEEP[0], SWEEP[1]);
    const bx = lerp(-BROOM_R * bs, W + BROOM_L * bs, sweep);
    const wiggle = Math.sin(bx / 22) * 10;                 // per px travelled, so it wiggles at a steady rate
    set(broomPos, { transform: `translate(${bx.toFixed(1)} ${gy}) scale(${bs.toFixed(3)})` });
    set(broomRot, { transform: `rotate(${wiggle.toFixed(2)})` });
    show(broomPos, sweep > 0 && sweep < 1 ? 1 : 0);
    swishes.forEach((sw, i) => sw.setAttribute("opacity", (0.4 + 0.4 * Math.abs(Math.sin(bx / 22 + i))).toFixed(2)));
    const swept = (x) => ramp(bx - x, 0, W * 0.05);     // 0 until the broom passes x, then 1

    // puddle grows, then is wiped up by the broom
    const grow = ease(ramp(a, 0.11, 0.2));
    const rx = W * 0.1 * grow * (1 - ramp(bx, pcx - W * 0.1, pcx + W * 0.1));
    set(puddle, { cx: pcx, cy: gy, rx: Math.max(0, rx), ry: 6 * s * grow });
    show(puddle, rx > 0.5 ? 1 : 0);

    // blobs in the water: drip down from the puddle, then swept away
    water.forEach((b, i) => {
      const t = ease(ramp(a, b.drop, b.drop + 0.08));
      const [tx, ty] = sandXY(b.u, b.v);
      let x = lerp(pcx + b.spread * W * 0.08, tx, t), y = lerp(gy, ty, t);
      const k = swept(tx);
      x += k * W * 0.05; y -= k * 12;
      place(waterEls[i], x, y, ramp(a, b.drop, b.drop + 0.01) * (1 - k));
    });

    // blobs that reach the clay: survive the broom; every other one then leaks back out,
    // the rest stay stored in the clay
    trapped.forEach((b, i) => {
      const t = ease(ramp(a, b.drop, b.drop + 0.12));
      const [cx2, cy2] = clayXY(b.u, b.v);
      let x = lerp(pcx + b.spread * W * 0.08, cx2, t), y = lerp(gy, cy2, t);
      const l = i % 2 ? 0 : ease(ramp(a, b.leak, b.leak + 0.1));
      if (l > 0) {
        const [ox, oy] = sandXY(b.ou, b.ov);
        x = lerp(cx2, ox, l) + Math.sin(l * Math.PI * 3 + b.wob) * 10 * (1 - l);
        y = lerp(cy2, oy, l);
      }
      place(trappedEls[i], x, y, ramp(a, b.drop, b.drop + 0.01));
    });

    // groundwater keeps flowing the whole time
    flows.forEach((f, i) => f.style.strokeDashoffset = (-a * W * (1.2 + i * 0.4)).toFixed(1));

    // ---- note captions: each fades in at its stage and then stays (scrolling back rewinds them) ----
    const noteT = [
      ease(ramp(a, 0.22, 0.27)),
      ease(ramp(a, 0.58, 0.62)),
      ease(ramp(a, 0.86, 0.9)),
    ];
    notes.forEach((note, n) => {
      const t = noteT[n];
      note.style.opacity = t.toFixed(3);
      note.style.translate = `0 ${((1 - t) * 14).toFixed(1)}px`;
      note.style.visibility = t < 0.003 ? "hidden" : "visible";
    });

    const n = a < 0.415 ? 0 : a < 0.715 ? 1 : 2;
    if (n !== current) {
      current = n;
      buttons.forEach((b, i) => b.classList.toggle("on", i === n));
    }
  };

  // px the broom travels across the sweep window (for a constant on-screen speed)
  const sweepPx = () => { layout(); return W + (BROOM_R + BROOM_L) * bs; };

  return { fig, buttons, holds, render, SWEEP, sweepPx };
})();

// ---------- food chain ----------
// Bottom-up pyramid with ONE set of dots (data-n on .chain): they appear in the bottom box,
// then hop up into each smaller box in turn, so the same amount ends up more and more crowded.
// Each dot has its own non-overlapping spot in every box; spots are measured in .chain pixels.
const foodChain = (() => {
  const chain = document.querySelector("#chain .chain");
  if (!chain) return null;
  const N = +chain.dataset.n || 20, DOT = 12, GAP = 3;
  const piles = [...chain.querySelectorAll(".pile")];
  let seed = 3;                                            // same scatter every load
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const dots = Array.from({ length: N }, () => chain.appendChild(document.createElement("i")));
  const jitter = piles.map(() => dots.map(() => [rnd(), rnd(), rnd()]));   // fixed, so a resize only re-fits
  let spots = [];                                          // spots[box][dot] = [x, y] in .chain px

  // split each box into a grid of cells at least one dot (+ gap) big, give each dot its own
  // random cell, and nudge it around inside that cell
  const scatter = () => {
    spots = piles.map((pile, b) => {
      const tier = pile.offsetParent;                        // .tier (positioned), inside .chain
      const ox = tier.offsetLeft + pile.offsetLeft + pile.clientLeft;
      const oy = tier.offsetTop + pile.offsetTop + pile.clientTop;
      const w = pile.clientWidth - 2 * GAP, h = pile.clientHeight - 2 * GAP;
      let cols = Math.max(1, Math.floor(w / (DOT + GAP))), rows = Math.max(1, Math.floor(h / (DOT + GAP)));
      while (cols * rows < N) cols++;                       // tiny box: squeeze rather than drop dots
      const cells = Array.from({ length: cols * rows }, (_, k) => k);
      const cw = Math.max(w, 0) / cols, ch = Math.max(h, 0) / rows;
      return dots.map((_, k) => {
        const [cell] = cells.splice(Math.floor(jitter[b][k][0] * cells.length), 1);   // take a free cell
        const c = cell % cols, r = Math.floor(cell / cols);
        return [ox + GAP + c * cw + Math.max(0, cw - DOT) * jitter[b][k][1],
                oy + GAP + r * ch + Math.max(0, ch - DOT) * jitter[b][k][2]];
      });
    });
  };
  scatter();
  addEventListener("resize", scatter);
  addEventListener("load", scatter);
  document.fonts?.ready.then(scatter);                     // label fonts can shift the layout

  // a: the slide's animation progress (0..1)
  //   0.06-0.22  dots pop into the bottom box, one after another
  //   then three moves, one per step up; each dot leaves a little after the one before
  const MOVES = [[0.28, 0.46], [0.5, 0.68], [0.72, 0.9]];
  // played as one stage: the moves, with the still gaps between them as short pauses
  const phases = [
    { a: 0,    b: 0.22, move: true },                      // dots pop into the bottom box
    { a: 0.22, b: 0.28 }, { a: 0.28, b: 0.46, move: true },
    { a: 0.46, b: 0.5 },  { a: 0.5,  b: 0.68, move: true },
    { a: 0.68, b: 0.72 }, { a: 0.72, b: 0.92, move: true },
  ];
  const render = (a) => {
    if (!spots.length) return;
    dots.forEach((d, k) => {
      const pop = ramp(a, 0.06 + (k / N) * 0.12, 0.06 + (k / N) * 0.12 + 0.04);
      let [x, y] = spots[0][k];
      MOVES.forEach(([m0, m1], step) => {
        const len = (m1 - m0) * 0.45, st = m0 + (k / N) * (m1 - m0 - len);
        const t = ease(ramp(a, st, st + len));
        if (t <= 0) return;
        const [x1, y1] = spots[step + 1][k];
        x = lerp(x, x1, t);
        y = lerp(y, y1, t) - Math.sin(t * Math.PI) * 14;    // little hop on the way up
      });
      d.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(pop < 1 ? pop * 1.25 : 1).toFixed(3)})`;
    });
  };
  return { render, phases };
})();

// ---------- funding bars: same number of segments per bar ----------
const BAR_STEPS = 5;
const barFills = [...document.querySelectorAll("#funding .fill")];
const barSegs = barFills.map((fill) =>
  Array.from({ length: BAR_STEPS }, () => fill.appendChild(document.createElement("i"))).map((seg) => {
    seg.className = "seg";
    return seg;
  })
);

// ---------- slides taller than the screen ----------
// Every slide is a fixed full-screen layer, so content taller than the screen
// needs handling. Its content goes in a .fit wrapper, and:
//   phones (narrow): the content scrolls up 1:1 with the page, like a normal
//     webpage; the slide's scroll track grows by the overflow so that happens
//     before it fades out (see `extra` in update())
//   wide but short windows: the content is shrunk to fit (CSS zoom)
// (Not the title, the animation, or the last slide, which scrolls inside itself
// when Works Cited is opened.)
const narrowMQ = matchMedia("(max-width: 700px)");
let onFit = () => {};                            // set to requestUpdate once that exists (below)
const fits = [...document.querySelectorAll(".scene:not(.hero):not(.canvas-scene):not(.plain) .inner")].map((inner) => {
  const fit = document.createElement("div");
  fit.className = "fit";
  fit.append(...inner.childNodes);
  inner.append(fit);
  return { inner, fit, scene: inner.parentElement, extra: 0 };
});
const fitToScreen = () => {
  for (const f of fits) {
    const { inner, fit, scene } = f;
    fit.style.zoom = "";
    scene.style.height = "";
    inner.classList.remove("scrolls");
    f.extra = 0;
    const cs = getComputedStyle(inner);
    const room = inner.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const need = fit.scrollHeight;
    if (need <= room + 1) continue;
    if (narrowMQ.matches) {
      f.extra = Math.ceil(need - room);
      inner.classList.add("scrolls");                          // top-aligned, so it scrolls from its top
      scene.style.height = `${scene.offsetHeight + f.extra}px`;
    } else {
      fit.style.zoom = (room / need).toFixed(3);
    }
  }
  onFit();
};
fitToScreen();
addEventListener("resize", fitToScreen);
addEventListener("load", fitToScreen);          // after fonts/images settle
document.querySelectorAll("img").forEach((im) => im.addEventListener("load", fitToScreen));   // real images, once added

// ---------- per-scene setup ----------
const scenes = [...document.querySelectorAll(".scene")].map((el) => ({
  el,
  inner: el.querySelector(".inner"),
  kids: [],                                                                            // set by findKids()
  seqs: [...el.querySelectorAll(".seq")],
  counts: [...el.querySelectorAll(".count")],
  hero: el.classList.contains("hero"),
  last: el.classList.contains("plain"),
  diffusion: el.contains(diffusion.fig),
  chain: !!el.querySelector("#chain"),
  funding: el.querySelector("#funding"),
  fit: fits.find((f) => f.scene === el),
}));

// Pinned (fixed-layer) timeline, in px scrolled into the track (p = -rect.top):
//   fade out : p from  H - 0.8vh to H - 0.4vh   (previous scene ends here...)
//   fade in  : p from -0.4vh to 0              (...then this one starts: no overlap)
//   reveal   : children from -0.35vh, staggered 0.08vh apart
//   animate  : p from  0.1vh to H - 0.9vh      (done before the fade out begins)
// The items on each slide that fade in one after another, top to bottom.
// A wrapper laid out with display: contents (the phone photo/stat pairing) has no
// box of its own, so its children are used instead, in on-screen order.
// .seq items are left out: they have their own pop-in.
const findKids = () => {
  for (const s of scenes) {
    const box = s.el.querySelector(".inner > .fit") || s.inner;
    s.kids.forEach((k) => { k.style.opacity = ""; k.style.translate = ""; });   // clear the old set
    s.kids = [...box.children]
      .filter((k) => !k.classList.contains("canvas"))                                  // canvas doesn't drift
      .flatMap((k) => (getComputedStyle(k).display === "contents" ? [...k.children] : [k]))
      .filter((k) => !k.classList.contains("seq"));
    if (s.kids.some((k) => k.parentElement !== box)) {
      s.kids.sort((x, y) => x.getBoundingClientRect().top - y.getBoundingClientRect().top);
    }
  }
  if (typeof onFit === "function") onFit();                                           // redraw with the new set
};
findKids();
addEventListener("resize", findKids);

const animStart = (vh) => vh * 0.1;
const animSpan = (H, vh) => Math.max(H - vh * 1.0, vh * 0.4);

const lift = reduced ? 0 : 1; // drift distance multiplier

// stop-motion "boil": every hand-cut edge and ink line (the shared SVG filters)
// re-jitters a few times per screen of scroll, cycling through 3 frames
const boil = (() => {
  const noise = [...document.querySelectorAll(".fx feTurbulence")];
  let frame = -1;
  return (screens) => {
    if (reduced) return;
    const f = Math.floor(screens * 8) % 3;
    if (f === frame) return;
    frame = f;
    noise.forEach((n, i) => n.setAttribute("seed", 1 + f * 7 + i * 3));
  };
})();

const dotsNav = document.querySelector(".dots");
const SPIN_PER_SCREEN = 90;       // degrees the active nav square turns per screen scrolled

function update(offset = 0) {
  const vh = window.innerHeight;

  // spin the active side-nav square clockwise with (smoothed) scroll
  const y = scrollY - offset;
  dotsNav.style.setProperty("--spin", `${((y / vh) * SPIN_PER_SCREEN).toFixed(2)}deg`);
  boil(y / vh);

  for (const s of scenes) {
    // where the scene *would* be at the smoothed scroll position
    const r = s.el.getBoundingClientRect();
    const rect = { top: r.top + offset, bottom: r.bottom + offset, height: r.height };
    if (rect.bottom < -vh || rect.top > 2 * vh) {           // far away: keep its layer hidden
      if (s.inner.style.visibility !== "hidden") { s.inner.style.opacity = 0; s.inner.style.visibility = "hidden"; }
      continue;
    }

    const H = rect.height;
    const p = -rect.top;                // px scrolled into this scene's track

    // fixed layer (every screen size): fades in and out in place, never scrolls
    const fadeIn = s.hero ? 1 : ease(ramp(p, -vh * 0.4, 0));
    const fadeOut = s.last ? 0 : ease(ramp(p, H - vh * 0.8, H - vh * 0.4));
    const a = clamp((p - animStart(vh)) / animSpan(H, vh));
    const kidT = (i) => ease(ramp(p, vh * (-0.35 + 0.08 * i), vh * (0.05 + 0.08 * i)));

    // phones: content taller than the screen scrolls up 1:1 with the page
    if (s.fit && s.fit.extra) {
      const shift = clamp(p - animStart(vh), 0, s.fit.extra);
      s.fit.fit.style.translate = `0 ${(-shift).toFixed(1)}px`;
    } else if (s.fit) s.fit.fit.style.translate = "";

    const op = fadeIn * (1 - fadeOut);
    s.inner.style.opacity = op.toFixed(3);
    s.inner.style.visibility = op < 0.003 ? "hidden" : "visible"; // hidden layers don't block clicks

    // children fade in one after another
    if (!s.hero) {
      s.kids.forEach((kid, i) => {
        const t = kidT(i);
        kid.style.opacity = t.toFixed(3);
        kid.style.translate = `0 ${((1 - t) * 20 * lift).toFixed(1)}px`;
      });
    }

    // items tagged .seq pop in across the pinned stretch
    s.seqs.forEach((el, i) => {
      const start = (i / s.seqs.length) * 0.55;
      const t = ease(ramp(a, start, start + 0.25));
      el.style.opacity = t.toFixed(3);
      el.style.translate = `0 ${((1 - t) * 30 * lift).toFixed(1)}px`;
    });

    s.counts.forEach((c) => {
      const to = +c.dataset.to;
      c.textContent = Math.round(to * ease(ramp(a, 0.1, 0.7))).toLocaleString();
    });

    if (s.diffusion) diffusion.render(a);

    if (s.chain && foodChain) foodChain.render(a);

    if (s.funding) {
      // both bars add segment i at the same moment; each segment grows quickly
      // (first 60% of its step) then holds, so the increments read clearly
      const k = ramp(a, 0.15, 0.8) * BAR_STEPS;
      const topIdx = Math.min(BAR_STEPS - 1, Math.floor(k)); // highest segment that has started
      const grown = Array.from({ length: BAR_STEPS }, (_, i) => ease(ramp(k - i, 0, 0.6)));
      const shown = grown.reduce((sum, g) => sum + g, 0) / BAR_STEPS; // share of bar revealed
      barFills.forEach((fill) => { fill.style.clipPath = `inset(${((1 - shown) * 100).toFixed(2)}% 0 0 0)`; });
      barSegs.forEach((segs) => segs.forEach((seg, i) => {
        seg.style.transform = `scaleY(${grown[i].toFixed(3)})`;
        seg.classList.toggle("top", i === topIdx);
      }));
    }
  }
}

// Smoothed scroll: mouse wheels jump ~100px per notch, so instead of drawing
// the slides at the real scroll position we glide a "visual" position toward it.
// The page still scrolls natively; only the drawing eases.
const SMOOTH_MS = 150;            // higher = floatier, lower = snappier
let visualY = scrollY;
let lastT = 0;
let running = false;

const frame = (t) => {
  const target = scrollY;
  const dt = lastT ? Math.min(t - lastT, 64) : 16;
  lastT = t;
  const k = reduced ? 1 : 1 - Math.exp(-dt / SMOOTH_MS);
  visualY += (target - visualY) * k;
  if (Math.abs(target - visualY) < 0.5) visualY = target;
  update(scrollY - visualY);
  if (visualY !== target) requestAnimationFrame(frame);
  else { running = false; lastT = 0; }
};
const requestUpdate = () => {
  if (!running) { running = true; requestAnimationFrame(frame); }
};
onFit = requestUpdate;                           // slide heights changed: redraw
addEventListener("scroll", requestUpdate, { passive: true });
addEventListener("resize", () => { visualY = scrollY; requestUpdate(); });
update();

// ---------- steppers: animations that play one stage per input ----------
// Inside a stepped slide (the back-diffusion drawing, the food chain), one scroll
// input (wheel notch / trackpad swipe / key / touch swipe) plays the next stage by itself.
//
// Browsers only let a page cancel the *first* wheel event of a gesture, so a
// swipe that starts above the slide can't be stopped by preventDefault. So
// instead of cancelling events, the page is locked (overflow: hidden) while
// you're inside the slide: native scrolling and momentum stop, wheel/key/touch
// input still arrives and is turned into steps. Arriving is detected from the
// scroll position itself, whatever caused it.
//
// Each stepped slide gets its own stepper (makeStepper); arrow-key glides and side-nav
// jumps are shared between them, since they pass through every slide.
const EASES = { io: ease, in: (t) => t * t, out: (t) => 1 - (1 - t) * (1 - t), lin: (t) => t };
const QUIET_MS = 220;                      // gap that ends a gesture (eats trackpad momentum)
const STEP_EPS = 2;
const root = document.documentElement;
const steppers = [];
const nav = { gliding: false, navigating: false, glideId: 0 };   // shared between the steppers

// scene: the slide; stops: a-values to rest at (first = its start, last = its end);
// segments(): the stages as [{ a, b, ms, e }] pieces covering stops[0]..last, played in order;
// skipBtn: optional ">>" button
const makeStepper = ({ scene, stops, segments, skipBtn }) => {
  const EPS = STEP_EPS;

  // a (animation progress) <-> scroll position
  const aToY = (a) => {
    const vh = innerHeight;
    return scene.getBoundingClientRect().top + scrollY + animStart(vh) + a * animSpan(scene.offsetHeight, vh);
  };
  const yToA = (y) => {
    const vh = innerHeight;
    return (y - scene.getBoundingClientRect().top - scrollY - animStart(vh)) / animSpan(scene.offsetHeight, vh);
  };

  // the part of the stage timeline between a0 and a1 (either direction)
  const timeline = (a0, a1) => {
    const lo = Math.min(a0, a1), hi = Math.max(a0, a1), fwd = a1 >= a0;
    const segs = [];
    for (const g of segments()) {
      if (g.b <= lo || g.a >= hi) continue;
      const f0 = Math.max(g.a, lo), f1 = Math.min(g.b, hi);
      const frac = (f1 - f0) / (g.b - g.a);
      let e = frac < 0.999 ? "lin" : g.e;                // part of a segment: keep it simple
      if (!fwd && e !== "lin") e = { io: "io", in: "out", out: "in" }[e];
      segs.push(fwd ? { from: f0, to: f1, ms: g.ms * frac, e } : { from: f1, to: f0, ms: g.ms * frac, e });
    }
    return fwd ? segs : segs.reverse();
  };

  let playing = false;
  let armed = true;                        // false right after a step, until the gesture goes quiet
  let lastInput = 0;
  let locked = false;
  let lastY = scrollY;

  const stopYs = () => stops.map(aToY);
  // -1 above the slide, 0 inside it (between the first and last stop), 1 below it
  const where = (y, ys) => (y < ys[0] - EPS ? -1 : y > ys[ys.length - 1] + EPS ? 1 : 0);

  const lock = (on) => {
    if (on === locked) return;
    locked = on;
    root.style.overflow = on ? "hidden" : "";
  };

  let playId = 0;                          // bumped to cancel a stage that's playing
  let playTarget = 0;                      // where the stage that's playing will end
  const playTo = (target) => {
    const id = ++playId;
    nav.glideId++;                                             // cancel any glide
    playTarget = target;
    playing = true;
    nav.gliding = false;
    nav.navigating = false;
    lock(true);
    // plays for everyone, reduced-motion included: each stage is started by the reader's own input
    const segs = timeline(yToA(scrollY), yToA(target));
    let i = 0, segStart = performance.now();
    const tick = (t) => {
      if (id !== playId) return;                               // cancelled (skip)
      while (i < segs.length && t - segStart >= segs[i].ms) { segStart += segs[i].ms; i++; }
      if (i < segs.length) {
        const g = segs[i];
        scrollTo({ top: aToY(lerp(g.from, g.to, EASES[g.e](clamp((t - segStart) / g.ms)))), behavior: "instant" });
        requestAnimationFrame(tick);
        return;
      }
      scrollTo({ top: target, behavior: "instant" });
      playing = false; armed = false; lastInput = performance.now(); lastY = scrollY;
    };
    requestAnimationFrame(tick);
  };

  const nextStop = (dir, ys, y) =>
    dir > 0 ? ys.find((v) => v > y + EPS) : [...ys].reverse().find((v) => v < y - EPS);

  // one input while inside the slide: play the next/previous stage, or leave at either end
  const step = (dir, delta) => {
    const ys = stopYs(), y = scrollY;
    if ((dir > 0 && y >= ys[ys.length - 1] - EPS) || (dir < 0 && y <= ys[0] + EPS)) {
      lock(false);                                             // leave: hand scrolling back
      scrollTo({ top: y + dir * Math.max(Math.abs(delta), 24), behavior: "instant" });
      return;
    }
    playTo(nextStop(dir, ys, y));
  };

  // arriving / leaving, detected from where the page actually is
  addEventListener("scroll", () => {
    const y = scrollY;
    if (!playing && !nav.navigating) {
      const ys = stopYs();
      const was = where(lastY, ys), now = where(y, ys);
      if (now !== 0) lock(false);
      else if (was === -1) playTo(ys[1]);                      // came in from above: play stage 1
      else if (was === 1) playTo(ys[ys.length - 1]);           // came back up from below: settle on the end
      else lock(true);
    }
    lastY = y;
  }, { passive: true });

  // swallow input while a stage plays and for the rest of the gesture that started it
  const gate = (dir, delta) => {
    const now = performance.now();
    const quiet = now - lastInput > QUIET_MS;
    lastInput = now;
    if (playing || nav.gliding) return;
    if (!armed) {
      if (!quiet) return;
      armed = true;
    }
    if (dir) step(dir, delta);
  };
  const ours = () => locked || playing || nav.gliding;   // a glide also swallows input until it lands

  addEventListener("wheel", (e) => {
    if (e.ctrlKey) return;                                     // ctrl+wheel = zoom
    if (!ours()) { lastInput = performance.now(); return; }    // normal scrolling elsewhere
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
    gate(Math.sign(e.deltaY), e.deltaY * unit);
  }, { passive: false });

  const KEYS = { ArrowDown: [1, 40], ArrowUp: [-1, -40], PageDown: [1, 0.9], PageUp: [-1, -0.9], " ": [1, 0.9] };
  addEventListener("keydown", (e) => {
    if (!ours() || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target.closest?.("input, textarea, select, button, summary, [contenteditable]")) return;
    let k = KEYS[e.key];
    if (!k) return;
    if (e.key === " " && e.shiftKey) k = [-1, -0.9];
    e.preventDefault();
    gate(k[0], Math.abs(k[1]) < 1 ? k[1] * innerHeight : k[1]);
  });

  // touch: one swipe = one stage
  let ty = 0, used = false;
  addEventListener("touchstart", (e) => { ty = e.touches[0].clientY; used = false; }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (!ours()) return;
    e.preventDefault();
    const dy = ty - e.touches[0].clientY;                      // > 0 = swiping up = scrolling down
    if (playing || nav.gliding || used || Math.abs(dy) < 24) return;
    used = true;
    step(Math.sign(dy), dy);
  }, { passive: false });

  // skip one stage: finish the one that's playing instantly, or jump straight to the
  // end of the next one. After the last stage it moves on to the next slide.
  const skip = () => {
    const ys = stopYs(), y = scrollY;
    const target = playing ? playTarget : ys.slice(1).find((v) => v > y + EPS);
    playId++;                                                  // cancel the stage in progress
    nav.glideId++;                                             // ...and any glide
    playing = false;
    nav.gliding = false;
    nav.navigating = false;
    armed = true;
    if (target === undefined) {                                // already at the end: next slide
      lock(false);
      const next = scene.nextElementSibling;
      const ny = next
        ? next.getBoundingClientRect().top + scrollY + animStart(innerHeight)
        : ys[ys.length - 1] + 50;
      scrollTo({ top: ny, behavior: "instant" });
    } else {
      lock(true);
      scrollTo({ top: target, behavior: "instant" });
    }
    lastY = scrollY;                                           // not an "arrival"
  };
  skipBtn?.addEventListener("click", skip);

  // left/right arrows inside the slide: play the next / previous stage.
  // Returns false at either end (or outside the slide) so the slide-to-slide nav takes over.
  const arrow = (dir) => {
    if (playing) return true;                                  // busy: ignore, like scrolling
    if (!locked) return false;
    const ys = stopYs(), y = scrollY;
    if ((dir > 0 && y >= ys[ys.length - 1] - EPS) || (dir < 0 && y <= ys[0] + EPS)) return false;
    playTo(nextStop(dir, ys, y));
    return true;
  };

  // a side-nav jump or glide has finished at the current position
  const settle = (fromAbove) => {
    lastY = scrollY;
    const ys = stopYs();
    if (where(scrollY, ys) !== 0) return;
    if (fromAbove) playTo(ys[1]);                              // arrived at the animation: play stage 1
    else lock(true);
  };

  // page loaded / restored part-way into the slide
  if (where(scrollY, stopYs()) === 0) lock(true);

  // stop whatever is playing and let go of the page (side-nav jumps)
  const release = () => {
    playId++;
    playing = false;
    armed = true;
    lock(false);
  };

  const api = {
    scene, playTo, stopYs, arrow, settle, lock, release,
    above: (y) => where(y, stopYs()) === -1,
    get playing() { return playing; },
  };
  steppers.push(api);
  return api;
};

// side-nav dots (and "Back to top") always work, even mid-animation: any stage playing (or arrow-key glide)
// is stopped, the page is unlocked, and the jump passes straight through the stepped slides
(() => {
  const endNav = () => {
    nav.navigating = false;
    steppers.forEach((s) => s.settle(false));
  };
  let navTimer = 0;
  document.querySelectorAll(".dots a, .to-top").forEach((a) => a.addEventListener("click", () => {
    nav.glideId++;                                             // stop a glide in progress
    nav.gliding = false;
    nav.navigating = true;
    steppers.forEach((s) => s.release());
    clearTimeout(navTimer);
    navTimer = setTimeout(endNav, 400);                        // in case the page doesn't move at all
  }));
  addEventListener("scroll", () => {                          // nav jump is over once scrolling stops
    if (!nav.navigating || nav.gliding) return;
    clearTimeout(navTimer);
    navTimer = setTimeout(endNav, 160);
  }, { passive: true });
})();

// smooth, timed scroll to another slide (arrow keys): the fades and builds on the
// way play out. Passes through stepped slides without triggering them; if it ends at
// one's start coming from above, its first stage plays as usual.
const glide = (target) => {
  const id = ++nav.glideId;
  nav.gliding = true;
  nav.navigating = true;
  steppers.forEach((s) => s.lock(false));
  const y0 = scrollY, t0 = performance.now();
  const fromAbove = steppers.map((s) => s.above(y0));
  const dur = clamp((Math.abs(target - y0) / innerHeight) * 700, 900, 2200);   // ~0.7s per screen
  const tick = (t) => {
    if (id !== nav.glideId) return;                            // cancelled (skip / stage)
    const k = clamp((t - t0) / dur);
    scrollTo({ top: lerp(y0, target, ease(k)), behavior: "instant" });
    if (k < 1) { requestAnimationFrame(tick); return; }
    nav.gliding = false;
    nav.navigating = false;
    steppers.forEach((s, i) => s.settle(fromAbove[i]));
  };
  requestAnimationFrame(tick);
};

// back-diffusion drawing: spill, broom sweep, years later
const stepper = (() => {
  const STEP_MS = 2800;                    // how long stages 1 and 3 take to play
  const SWEEP_PX_S = 650;                  // broom speed, px per second, on every screen
  const LEAD_MS = 700, TAIL_MS = 500;      // stage 2: before the broom comes in / after it leaves
  const [h1, h2, h3] = diffusion.holds, [s0, s1] = diffusion.SWEEP;
  // Stage 2 is split so the sweep itself runs at a constant px/second (its length follows
  // the screen width); the broom is off screen where the speed changes, so the joins never show.
  return makeStepper({
    scene: scenes.find((s) => s.diffusion).el,
    stops: [0, h1, h2, h3],                // start, after spill, after cleanup, end
    skipBtn: diffusion.fig.querySelector(".skip"),
    segments: () => [
      { a: 0,  b: h1, ms: STEP_MS, e: "io" },                                     // 1. spill
      { a: h1, b: s0, ms: LEAD_MS, e: "in" },                                     // 2. drum fades, broom about to enter
      { a: s0, b: s1, ms: (diffusion.sweepPx() / SWEEP_PX_S) * 1000, e: "lin" },  //    the sweep: constant speed
      { a: s1, b: h2, ms: TAIL_MS, e: "out" },                                    //    broom gone, note 2 settles
      { a: h2, b: h3, ms: STEP_MS, e: "io" },                                     // 3. years later
    ],
  });
})();

// diffusion buttons jump to that stage (and play it)
diffusion.buttons.forEach((b, i) => b.addEventListener("click", () => {
  if (!stepper.playing) stepper.playTo(stepper.stopYs()[i + 1]);
}));

// food chain: the whole thing plays from one input, pausing briefly between steps up
if (foodChain) {
  const MOVE_MS = 1500, PAUSE_MS = 250;
  const ph = foodChain.phases;
  makeStepper({
    scene: scenes.find((s) => s.chain).el,
    stops: [ph[0].a, ph[ph.length - 1].b],                 // just the start and the end
    skipBtn: document.querySelector("#chain .skip"),
    segments: () => ph.map((p) => ({ a: p.a, b: p.b, ms: p.move ? MOVE_MS : PAUSE_MS, e: p.move ? "io" : "lin" })),
  });
}

// ---------- left / right arrows: stage by stage, slide by slide ----------
// Each slide's "entirety" is the scroll position where everything on it has
// finished appearing. → glides to the next such position, ← to the previous one.
// Inside a stepped slide the arrows play stages instead (see makeStepper's arrow).
(() => {
  const EPS = 2;
  const targets = () => {
    const vh = innerHeight;
    const max = document.documentElement.scrollHeight - vh;
    return scenes.map((s) => {
      const st = steppers.find((t) => t.scene === s.el);
      if (st) {                                                // in from before: its start (plays stage 1);
        const ys = st.stopYs();                                // back from after: the finished animation
        return { fwd: ys[0], back: ys[ys.length - 1] };
      }
      const top = s.el.getBoundingClientRect().top + scrollY;
      let y;
      if (s.hero) y = 0;
      else y = top + Math.max(0, s.el.offsetHeight - vh * 0.88);               // a = 1, before the fade out
      y = clamp(y, 0, max);
      return { fwd: y, back: y };
    });
  };

  addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    e.preventDefault();
    const dir = e.key === "ArrowRight" ? 1 : -1;
    if (nav.gliding) return;                                   // busy: ignore, like scrolling
    if (steppers.some((s) => s.arrow(dir))) return;
    const y = scrollY, T = targets();
    const c = dir > 0 ? T.map((t) => t.fwd).filter((v) => v > y + EPS)
                      : T.map((t) => t.back).filter((v) => v < y - EPS);
    if (!c.length) return;
    glide(dir > 0 ? Math.min(...c) : Math.max(...c));          // smooth: fades + builds play on the way
  });
})();

// ---------- side nav ----------
(() => {
  const links = [...document.querySelectorAll(".dots a")];
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) {
        links.forEach((l) => l.classList.toggle("on", l.dataset.part === e.target.dataset.part));
      }
    });
  }, { rootMargin: "-45% 0px -45% 0px" });
  scenes.forEach((s) => io.observe(s.el));
})();
