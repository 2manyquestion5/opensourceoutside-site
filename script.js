/*
  Open Source Outside: version 3, "Neighbourhoods". See PLAN.md for the decisions.

  The idea in one breath: an endless world of neighbourhoods, each generated
  from its own number, so every one is different but the same every visit.
  Connections run between them. The loop (Notice, Share, Understand, Plan,
  Fix) runs inside every neighbourhood: people notice things, the hub shares
  and plans, a crew walks out and fixes. Fixes make neighbourhoods and their
  connections better; wear slowly makes them worse.

  Parts, in order:
   1. Helpers        small tools used everywhere
   2. Memory         what this browser remembers between visits
   3. Theme          the round light/dark button
   4. The world      how a neighbourhood and a connection are generated
   5. Drawing        putting the neighbourhoods near the camera on screen
   6. People         residents, explorers and crews
   7. Reports        records that go round the loop and get fixed
   8. Feed           the live lines at the bottom left
   9. Camera         moving, zooming, the three zoom levels
  10. Cards          neighbourhoods, how it works, designs, the roadmap, following
  11. Visitors       your reports, ideas, start fresh
  12. Input          mouse, touch, keyboard
  13. Running        the animation loop and start-up

  Built into the browser: document, createElementNS, setAttribute,
  requestAnimationFrame, addEventListener, localStorage, matchMedia, Math, Map.
  Every other name is ours. All of it sits inside { } so our names can't
  clash with anything else.
*/
{
  /* ===================== 1. Helpers ===================== */
  const CONTACT = "hello@opensourceoutside.org";     // also in index.html: replace both
  const NS = "http://www.w3.org/2000/svg";
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function add(parent, tag, attrs = {}) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    parent.append(el);
    return el;
  }
  const label = (parent, x, y, str, cls, anchor = "middle") => { const t = add(parent, "text", { x, y, class: cls, "text-anchor": anchor }); t.textContent = str; return t; };
  // Repeatable random numbers: the same seed always gives the same sequence.
  function mulberry32(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // One number for every grid cell, so cell (3, -2) always gets the same neighbourhood.
  function cellSeed(i, j) {
    let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ 0x5bd1e995;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  }
  // A wobbly closed outline round (cx, cy).
  function blob(cx, cy, r, wobble, seed) {
    const n = 12, pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, rr = r * (1 + wobble * Math.sin(seed * 3.1 + i * 2.3));
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
    const f = (p) => p.map((v) => v.toFixed(1)).join(" ");
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    let d = "M" + f(mid(pts[n - 1], pts[0]));
    for (let i = 0; i < n; i++) d += " Q" + f(pts[i]) + " " + f(mid(pts[i], pts[(i + 1) % n]));
    return d + "Z";
  }
  const circles = (list) => list.map(([x, y, r]) => `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`).join("");
  const tip = $(".tooltip");
  let tipTimer = 0;
  function showTip(str, x, y, ms) {
    tip.textContent = str;
    tip.style.transform = `translate(${Math.min(x + 14, innerWidth - 290)}px, ${Math.max(8, y - 46)}px)`;
    tip.classList.add("on");
    clearTimeout(tipTimer);
    if (ms) tipTimer = setTimeout(() => tip.classList.remove("on"), ms);
  }
  const hideTip = () => tip.classList.remove("on");

  /* ===================== 2. Memory ===================== */
  // Everything this browser remembers, in one object, saved as JSON in
  // localStorage. Wrapped in try: some browsers block storage.
  const KEY = "oso-world-v3";
  const fresh = () => ({ known: ["0,0", "1,0", "-1,0", "0,1", "0,-1"], hoods: {}, links: {}, segFixed: {}, totals: { reported: 0, fixed: 0 },
                         fixedLog: [], ideas: [], impact: { added: 0, fixed: 0 }, visits: 0 });
  let S;
  try { S = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { S = fresh(); }
  S.visits++;
  const known = new Set(S.known);
  let dirty = true;
  const remember = () => { dirty = true; };
  setInterval(() => { if (!dirty) return; S.known = [...known]; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* not saved */ } dirty = false; }, 3000);

  /* ===================== 3. Theme ===================== */
  const root = document.documentElement;
  try { const t = localStorage.getItem("oso-theme"); if (t) root.dataset.theme = JSON.parse(t); } catch { /* follow the system */ }
  $(".theme").addEventListener("click", () => {
    const now = root.dataset.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    root.dataset.theme = now === "light" ? "dark" : "light";
    try { localStorage.setItem("oso-theme", JSON.stringify(root.dataset.theme)); } catch { /* fine */ }
  });

  /* ===================== 4. The world ===================== */
  // The world is a grid of 900 by 900 cells, one neighbourhood per cell.
  // Nothing is stored about a neighbourhood's shape: it is worked out from
  // its seed whenever it's needed. Only what changes (its condition, what's
  // fixed) is remembered.
  const CELL = 900;
  const TYPES = [
    { id: "centre", name: "Old centre", suffix: ["Market", "Old Town", "Cross"], lead: "Narrow, irregular streets round a square. Lots of people, so lots of wear." },
    { id: "river", name: "River quarter", suffix: ["Quay", "Bridge", "Banks"], lead: "Streets that stop at the water, and a few bridges that everything depends on." },
    { id: "garden", name: "Garden suburb", suffix: ["Gardens", "Green", "Lanes"], lead: "Curving lanes and big gardens. Quiet and green, but every trip is the long way round." },
    { id: "park", name: "Park edge", suffix: ["Common", "Fields", "Wood"], lead: "Half park, half houses. The park is the reason people live here." },
    { id: "works", name: "Workshop strip", suffix: ["Works", "Yards", "Wharf"], lead: "Long straight streets and big yards. Built for trucks, not for people." },
    { id: "grid", name: "New district", suffix: ["Rise", "Heights", "Row"], lead: "A tidy grid, built all at once. So everything wears out at the same time too." },
  ];
  const PREFIX = ["Elm", "Mill", "Brook", "Linden", "Heath", "Ash", "Willow", "Stone", "Haven", "Beacon", "Orchard", "Fen", "Copper", "Lark", "Clay", "Rook", "Sorrel", "Alder", "Hazel", "Kestrel", "Thorn", "Cedar"];
  const key = (i, j) => `${i},${j}`;
  const parseKey = (k) => k.split(",").map(Number);

  // The core of a neighbourhood: where it is, how big, what kind, its name.
  const coreCache = new Map();
  function core(i, j) {
    const k = key(i, j);
    if (coreCache.has(k)) return coreCache.get(k);
    const seed = cellSeed(i, j), R = mulberry32(seed);
    const type = i === 0 && j === 0 ? TYPES[0] : TYPES[Math.floor(R() * TYPES.length)];
    const c = {
      key: k, i, j, seed, type,
      x: i * CELL + CELL / 2 + (R() - 0.5) * 200, y: j * CELL + CELL / 2 + (R() - 0.5) * 200,
      r: 255 + R() * 65,
      // The first word steps through the list by 7 per column and 13 per row, so
      // neighbours never share a name; the same names only come back far apart.
      name: PREFIX[(((i * 7 + j * 13) % PREFIX.length) + PREFIX.length) % PREFIX.length] + " " + type.suffix[Math.floor(R() * type.suffix.length)],
      base: 0.3 + R() * 0.45,                        // starting condition
    };
    coreCache.set(k, c);
    return c;
  }
  const hoodAt = (p) => {
    const i = Math.floor(p.x / CELL), j = Math.floor(p.y / CELL);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const c = core(i + di, j + dj); if (dist(p, c) < c.r) return c; }
    return null;
  };
  const hoodState = (k) => (S.hoods[k] ||= { c: core(...parseKey(k)).base, fixed: 0, busy: 0, rd: 0 });
  const stateOf = (v) => (v < 0.45 ? "weak" : v < 0.75 ? "fair" : "good");

  // Connections. Each cell owns the one to its right and the one below,
  // and sometimes a diagonal, so every connection has exactly one owner.
  function owned(i, j) {
    const s = cellSeed(i, j), out = [[i + 1, j], [i, j + 1]];
    if (s % 4 === 0) out.push([i + 1, j + 1]);
    if (s % 7 === 3) out.push([i + 1, j - 1]);
    return out.map(([bi, bj]) => link(core(i, j), core(bi, bj)));
  }
  function incident(i, j) {
    const list = owned(i, j);
    for (const [ni, nj] of [[i - 1, j], [i, j - 1], [i - 1, j - 1], [i - 1, j + 1]])
      for (const l of owned(ni, nj)) if (l.b === core(i, j)) list.push(l);
    return list;
  }
  const KINDS = { road: { word: "road", layer: "routes" }, path: { word: "footpath", layer: "routes" }, green: { word: "green corridor", layer: "nature" } };
  const linkCache = new Map();
  function link(a, b) {
    const k = a.key + ">" + b.key;
    if (linkCache.has(k)) return linkCache.get(k);
    const R = mulberry32(a.seed ^ (b.seed * 7));
    const kind = ["road", "road", "road", "road", "path", "path", "path", "green", "green", "green"][Math.floor(R() * 10)];
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), ux = dx / d, uy = dy / d;
    const p0 = { x: a.x + ux * a.r * 0.92, y: a.y + uy * a.r * 0.92 }, p2 = { x: b.x - ux * b.r * 0.92, y: b.y - uy * b.r * 0.92 };
    const bend = (R() - 0.5) * 140, p1 = { x: (p0.x + p2.x) / 2 - uy * bend, y: (p0.y + p2.y) / 2 + ux * bend };
    const at = (t) => ({ x: (1 - t) ** 2 * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x, y: (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y });
    const l = { key: k, a, b, kind, base: 0.2 + R() * 0.6, d: `M${p0.x.toFixed(1)} ${p0.y.toFixed(1)}Q${p1.x.toFixed(1)} ${p1.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`, at, mid: at(0.5) };
    linkCache.set(k, l);
    return l;
  }
  const linkCond = (l) => S.links[l.key] ?? l.base;
  const linkOpen = (l) => known.has(l.a.key) && known.has(l.b.key);
  const other = (l, c) => (l.a === c ? l.b : l.a);

  // The detail of a neighbourhood: its streets and things. Also worked out
  // from the seed, only when needed, then kept in memory.
  const detailCache = new Map();
  function detail(c) {
    if (detailCache.has(c.key)) return detailCache.get(c.key);
    const R = mulberry32(c.seed ^ 0x9e3779b9), segs = [], skips = [];
    const inside = (p, f = 0.86) => dist(p, c) < c.r * f;
    const skipped = (p) => skips.some((s) => s(p));
    // A street grid: blocks of stepA by stepB, turned by `angle`, with some
    // streets left out (`drop`) and lines shifted a little (`jitter`).
    function grid(stepA, stepB, angle, drop, jitter) {
      const cos = Math.cos(angle), sin = Math.sin(angle), W = (u, v) => ({ x: c.x + u * cos - v * sin, y: c.y + u * sin + v * cos });
      const lines = (step, len, flip) => {
        for (let v = -c.r; v <= c.r; v += step) {
          const vv = v + (R() - 0.5) * jitter * step;
          for (let u = -c.r; u < c.r; u += len) {
            const p = flip ? W(vv, u) : W(u, vv), q = flip ? W(vv, u + len) : W(u + len, vv), m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
            if (inside(m) && R() > drop && !skipped(m)) segs.push([p.x, p.y, q.x, q.y]);
          }
        }
      };
      lines(stepB, stepA, false); lines(stepA, stepB, true);
    }
    const dir = R() * Math.PI * 2, out = { segs, parks: [], trees: [], benches: [], river: null, square: null };
    const t = c.type.id;
    if (t === "centre") { out.square = { x: c.x, y: c.y, r: 75 }; skips.push((p) => dist(p, out.square) < 88); grid(48, 56, R() * Math.PI, 0.12, 0.55); }
    if (t === "river") {
      const ux = Math.cos(dir), uy = Math.sin(dir);
      out.river = `M${c.x - ux * c.r * 1.3} ${c.y - uy * c.r * 1.3}Q${c.x - uy * 60} ${c.y + ux * 60} ${c.x + ux * c.r * 1.3} ${c.y + uy * c.r * 1.3}`;
      skips.push((p) => Math.abs((p.x - c.x) * uy - (p.y - c.y) * ux) < 48 && R() > 0.12);   // a few streets cross: bridges
      grid(62, 62, dir + (R() - 0.5) * 0.3, 0.1, 0.25);
    }
    if (t === "garden") {
      for (const f of [0.3, 0.55, 0.8]) {
        const n = 22, pts = [];
        for (let k = 0; k <= n; k++) { const a = (k / n) * Math.PI * 2, w = 1 + 0.08 * Math.sin(k * 1.7 + f * 9); pts.push({ x: c.x + Math.cos(a) * c.r * f * w, y: c.y + Math.sin(a) * c.r * f * w }); }
        for (let k = 0; k < n; k++) if (R() > 0.12) segs.push([pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y]);
      }
      for (let s = 0; s < 6; s++) {
        const a = dir + s * 1.05 + (R() - 0.5) * 0.4;
        for (let k = 0; k < 4; k++) { const f0 = 0.12 + k * 0.2, f1 = f0 + 0.2; segs.push([c.x + Math.cos(a) * c.r * f0, c.y + Math.sin(a) * c.r * f0, c.x + Math.cos(a + 0.05) * c.r * f1, c.y + Math.sin(a + 0.05) * c.r * f1]); }
      }
    }
    if (t === "park") {
      const pk = { x: c.x + Math.cos(dir) * c.r * 0.35, y: c.y + Math.sin(dir) * c.r * 0.35, r: c.r * 0.55 };
      out.parks.push(pk); skips.push((p) => dist(p, pk) < pk.r * 1.05);
      grid(60, 64, R() * Math.PI, 0.15, 0.35);
    }
    if (t === "works") grid(200, 95, R() * Math.PI, 0.1, 0.1);
    if (t === "grid") grid(70, 70, Math.round(R() * 6) * (Math.PI / 12), 0.04, 0);
    if (t !== "park" && t !== "works") for (let k = 0; k < 1 + Math.floor(R() * 2); k++) {
      const a = R() * Math.PI * 2, d = R() * c.r * 0.6;
      out.parks.push({ x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d, r: 35 + R() * 35 });
    }
    // Main streets: from the middle out towards each connection.
    out.mains = incident(c.i, c.j).map((l) => { const o = other(l, c), d = dist(o, c); return [c.x, c.y, c.x + ((o.x - c.x) / d) * c.r * 0.95, c.y + ((o.y - c.y) / d) * c.r * 0.95]; });
    const m0 = out.mains[0];
    out.busy = { x: c.x + (m0[2] - c.x) * 0.55, y: c.y + (m0[3] - c.y) * 0.55 };
    const ha = dir + Math.PI * 0.75;
    out.hub = { x: c.x + Math.cos(ha) * c.r * 0.38, y: c.y + Math.sin(ha) * c.r * 0.38 };
    if (!out.square && (t === "grid" || t === "garden") && R() < 0.6) out.square = { x: c.x - Math.cos(ha) * c.r * 0.35, y: c.y - Math.sin(ha) * c.r * 0.35, r: 60 };
    // Problem streets: a few sections that don't work for everyone.
    const what = ["curb", "steps", "rough", "curb", "steps", "rough"];
    out.problems = [];
    for (let k = 0; k < 4 + Math.floor(R() * 3) && segs.length; k++) {
      const idx = Math.floor(R() * segs.length), s = segs[idx];
      if (out.problems.some((q) => q.idx === idx)) continue;
      out.problems.push({ idx, what: what[k], x: (s[0] + s[2]) / 2, y: (s[1] + s[3]) / 2 });
    }
    for (let k = 0; k < 4 + Math.floor(R() * 4) && segs.length; k++) {
      const s = segs[Math.floor(R() * segs.length)], len = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1;
      out.benches.push({ x: (s[0] + s[2]) / 2 - ((s[3] - s[1]) / len) * 12, y: (s[1] + s[3]) / 2 + ((s[2] - s[0]) / len) * 12, a: Math.atan2(s[3] - s[1], s[2] - s[0]) });
    }
    if (out.square) for (const a of [0.5, 2.6, 4.4]) out.benches.push({ x: out.square.x + Math.cos(a) * (out.square.r - 18), y: out.square.y + Math.sin(a) * (out.square.r - 18), a: a + Math.PI / 2 });
    const nTrees = { garden: 46, park: 34, works: 6, centre: 10, river: 18, grid: 16 }[t];
    for (let k = 0; k < nTrees; k++) {
      if (t === "park" && k < 30) { const pk = out.parks[0], a = R() * Math.PI * 2, d = Math.sqrt(R()) * pk.r * 0.9; out.trees.push([pk.x + Math.cos(a) * d, pk.y + Math.sin(a) * d, 9 + R() * 7]); continue; }
      if (!segs.length) break;
      const s = segs[Math.floor(R() * segs.length)], f = R();
      out.trees.push([s[0] + (s[2] - s[0]) * f + (R() - 0.5) * 30, s[1] + (s[3] - s[1]) * f + (R() - 0.5) * 30, 6 + R() * 5]);
    }
    detailCache.set(c.key, out);
    return out;
  }

  /* ===================== 5. Drawing ===================== */
  const svg = $(".map-svg");
  const defs = add(svg, "defs");
  { const p = add(defs, "pattern", { id: "open", width: 36, height: 36, patternUnits: "userSpaceOnUse" }); add(p, "circle", { cx: 18, cy: 18, r: 1.8, style: "fill: var(--faint)", opacity: 0.6 }); }
  const world = add(svg, "g");
  add(world, "rect", { x: -1e7, y: -1e7, width: 2e7, height: 2e7, class: "c-open" });
  const gLand = add(world, "g"), gStreets = add(world, "g", { class: "lvl-detail" }), gLinks = add(world, "g"), gThings = add(world, "g", { class: "lvl-detail" }),
        gLabels = add(world, "g"), gDyn = add(world, "g", { class: "lvl-mid" });

  const rendered = new Map();                       // neighbourhoods on screen now, by key
  const linkEls = new Map();                        // connection lines on screen now, by key
  let level = "mid";

  function renderHood(i, j) {
    const c = core(i, j), isKnown = known.has(c.key), rec = { c, els: [], detail: false, shown: 0, pb: new Map() };
    const put = (el) => (rec.els.push(el), el);
    const outline = blob(c.x, c.y, c.r, 0.1, c.seed % 97);
    if (!isKnown) {
      put(add(gLand, "path", { d: outline, class: "h-unknown" }));
      put(label(gLabels, c.x, c.y + 8, "Not mapped yet", "h-ask lvl-mid"));
    } else {
      rec.edge = put(add(gLand, "path", { d: outline, class: "h-land" }));
      rec.wash = put(add(gLabels, "path", { d: outline, class: "h-wash" }));
      const far = put(add(gLabels, "text", { x: c.x, y: c.y - 20, class: "h-far", "text-anchor": "middle" }));
      const [w1, ...w2] = c.name.split(" ");
      add(far, "tspan", { x: c.x }).textContent = w1;
      add(far, "tspan", { x: c.x, dy: 118 }).textContent = w2.join(" ");
      rec.nameY = c.y - c.r * 0.55; rec.nameW = c.name.length * 27;
      put(label(gLabels, c.x, rec.nameY, c.name, "h-name"));
      put(label(gLabels, c.x, rec.nameY + 30, c.type.name, "h-type"));
      rec.ringAt = { x: c.x + rec.nameW / 2 + 34, y: rec.nameY - 15 };
      put(add(gLabels, "circle", { cx: rec.ringAt.x, cy: rec.ringAt.y, r: 20, class: "ring-bg" }));
      rec.ring = put(add(gLabels, "path", { class: "ring" }));
      rec.shown = hoodState(c.key).c;
      drawRing(rec);
      const here = people.filter((p) => p.kind === "resident" && p.hood === c).length;   // re-drawing must not add more people
      for (let n = here; n < (c.type.id === "centre" ? 6 : 4); n++) newPerson("resident", c);
    }
    for (const l of owned(i, j)) {
      const el = add(gLinks, "path", { d: l.d, "data-layer": KINDS[l.kind].layer });
      linkEls.set(l.key, { el, l }); rec.els.push(el);
      paintLink(l);
    }
    rendered.set(c.key, rec);
    paintHood(c.key);
    if (isKnown && level !== "far") addDetail(rec);
  }
  // Streets and things: only drawn when you're close enough to see them.
  function addDetail(rec) {
    if (rec.detail || !known.has(rec.c.key)) return;
    rec.detail = true;
    const c = rec.c, d = detail(c), put = (el) => (rec.els.push(el), el);
    for (const pk of d.parks) put(add(gStreets, "path", { d: blob(pk.x, pk.y, pk.r, 0.15, pk.x), class: "c-park" }));
    if (d.river) {
      const id = "clip-" + c.key.replace(",", "_").replace(/-/g, "m");
      if (!document.getElementById(id)) add(add(defs, "clipPath", { id }), "path", { d: blob(c.x, c.y, c.r, 0.1, c.seed % 97) });
      put(add(gStreets, "path", { d: d.river, class: "c-water", "clip-path": `url(#${id})` }));
    }
    const bad = new Set(d.problems.filter((q) => !S.segFixed[c.key + ":" + q.idx]).map((q) => q.idx));
    put(add(gStreets, "path", { d: d.segs.map((s, k) => (bad.has(k) ? "" : `M${s[0].toFixed(1)} ${s[1].toFixed(1)}L${s[2].toFixed(1)} ${s[3].toFixed(1)}`)).join(""), class: "c-minor" }));
    for (const q of d.problems) if (bad.has(q.idx)) { const s = d.segs[q.idx]; rec.pb.set(q.idx, put(add(gStreets, "line", { x1: s[0], y1: s[1], x2: s[2], y2: s[3], class: "pb pb-" + q.what }))); }
    put(add(gStreets, "path", { d: d.mains.map((m) => `M${m[0].toFixed(1)} ${m[1].toFixed(1)}L${m[2].toFixed(1)} ${m[3].toFixed(1)}`).join(""), class: "c-major" }));
    put(add(gThings, "path", { d: circles(d.trees), class: "c-tree" }));
    put(add(gThings, "path", { d: d.benches.map((b) => { const cx = Math.cos(b.a) * 11, sy = Math.sin(b.a) * 11, nx = -Math.sin(b.a) * 5, ny = Math.cos(b.a) * 5;
      return `M${b.x - cx} ${b.y - sy}L${b.x + cx} ${b.y + sy}M${b.x - cx + nx} ${b.y - sy + ny}L${b.x + cx + nx} ${b.y + sy + ny}`; }).join(""), class: "t-bench" }));
    if (d.square) {
      put(add(gThings, "circle", { cx: d.square.x, cy: d.square.y, r: d.square.r, class: "t-square" }));
      put(add(gThings, "rect", { x: d.square.x - 10, y: d.square.y - 10, width: 20, height: 20, rx: 3, class: "t-event" }));
      put(label(gThings, d.square.x, d.square.y + 30, "Square: events", "t-label"));
    }
    const h = d.hub;
    rec.hub = put(add(gThings, "path", { d: `M${h.x - 18} ${h.y + 14}V${h.y - 6}L${h.x} ${h.y - 20}L${h.x + 18} ${h.y - 6}V${h.y + 14}Z`, class: "t-hub" }));
    put(add(gThings, "rect", { x: h.x - 5, y: h.y - 2, width: 10, height: 10, rx: 2, class: "t-hubdot" }));
    put(label(gThings, h.x, h.y + 34, "Hub: ijs and tools", "t-label"));
    rec.busy = put(add(gThings, "g"));
    drawBusy(rec);
  }
  function drawBusy(rec) {
    const b = detail(rec.c).busy, st = hoodState(rec.c.key);
    rec.busy.innerHTML = "";
    if (st.rd) {
      add(rec.busy, "rect", { x: b.x - 22, y: b.y - 22, width: 44, height: 44, rx: 6, class: "t-raised" });
      for (const o of [-12, 0, 12]) add(rec.busy, "line", { x1: b.x - 16, x2: b.x + 16, y1: b.y + o, y2: b.y + o, class: "t-raised" });
      label(rec.busy, b.x, b.y + 42, "Raised crossing", "t-label");
    } else {
      add(rec.busy, "circle", { cx: b.x, cy: b.y, r: 22, class: "t-busy" });
      label(rec.busy, b.x, b.y + 42, `Busy crossing${st.busy ? `, fixed ${st.busy}×` : ""}`, "t-label");
    }
  }
  function unrenderHood(k, keepPeople) {
    const rec = rendered.get(k);
    if (!rec) return;
    for (const el of rec.els) el.remove();
    for (const l of owned(rec.c.i, rec.c.j)) linkEls.delete(l.key);
    if (!keepPeople) for (let n = people.length - 1; n >= 0; n--) if (people[n].kind !== "crew" && people[n].hood === rec.c) { people[n].el.remove(); people.splice(n, 1); }
    rendered.delete(k);
  }
  function paintHood(k) {
    const rec = rendered.get(k);
    if (!rec || !rec.edge) return;
    const s = stateOf(hoodState(k).c);
    rec.edge.setAttribute("class", "h-land h-" + s);
    rec.wash.setAttribute("class", "h-wash h-" + s);
    rec.ring.setAttribute("class", "ring h-" + s);
  }
  function paintLink(l) {
    const e = linkEls.get(l.key);
    if (!e) return;
    e.el.setAttribute("class", `l-line ${linkOpen(l) ? "l-" + stateOf(linkCond(l)) : "l-unknown"}${l.kind === "green" ? " l-green" : ""}`);
  }
  // The condition ring next to a name: fills smoothly towards the real value.
  function drawRing(rec) {
    const { x, y } = rec.ringAt, r = 20, a = clamp(rec.shown, 0.001, 0.999) * Math.PI * 2;
    rec.ring.setAttribute("d", `M${x} ${y - r}A${r} ${r} 0 ${a > Math.PI ? 1 : 0} 1 ${(x + Math.sin(a) * r).toFixed(1)} ${(y - Math.cos(a) * r).toFixed(1)}`);
  }
  // Keep exactly the neighbourhoods around the camera on screen.
  let lastRange = "";
  function updateVisible(force) {
    const hw = vw / 2 / cam.z, hh = vh / 2 / cam.z;
    const i0 = Math.floor((cam.x - hw) / CELL) - 1, i1 = Math.floor((cam.x + hw) / CELL) + 1, j0 = Math.floor((cam.y - hh) / CELL) - 1, j1 = Math.floor((cam.y + hh) / CELL) + 1;
    const range = [i0, i1, j0, j1].join();
    if (range === lastRange && !force) return;
    lastRange = range;
    for (const [k, rec] of rendered) if (rec.c.i < i0 || rec.c.i > i1 || rec.c.j < j0 || rec.c.j > j1) unrenderHood(k);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) if (!rendered.has(key(i, j))) renderHood(i, j);
  }
  // A neighbourhood gets mapped: redraw it and its neighbours (their connections change too).
  function markKnown(c) {
    if (known.has(c.key)) return;
    known.add(c.key); hoodState(c.key); remember();
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const k = key(c.i + di, c.j + dj); if (rendered.has(k)) unrenderHood(k, true); }
    updateVisible(true);
  }

  /* ===================== 6. People ===================== */
  // Residents wander round their neighbourhood and now and then walk over to
  // the next one. If that one isn't mapped yet, they map it by getting there.
  // Crews come out of the hub to fix things, then go back.
  const NAMES = ["Ada", "Sam", "Noor", "Jules", "Mo", "Lea", "Tomás", "Iris", "Kofi", "Mei", "Ravi", "Fenna", "Yusuf", "Lotte", "Ines", "Bram", "Zoë", "Amir"];
  const people = [];
  function spotIn(c) {
    if (rendered.get(c.key)?.detail) { const s = pick(detail(c).segs); if (s) return { x: s[0], y: s[1] }; }
    const a = rnd(0, Math.PI * 2), d = Math.sqrt(Math.random()) * c.r * 0.7;
    return { x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d };
  }
  function newPerson(kind, c, at) {
    const p = { kind, hood: c, name: pick(NAMES), wait: rnd(0, 3000), speed: kind === "crew" ? rnd(80, 100) : rnd(22, 42), doing: "out for a walk", ...(at || spotIn(c)) };
    p.tx = p.x; p.ty = p.y;
    p.el = add(gDyn, "circle", { cx: p.x, cy: p.y, r: kind === "crew" ? 8 : 6.5, class: kind === "crew" ? "p-crew" : "p-person" });
    people.push(p);
    return p;
  }
  function chooseNext(p) {
    p.goingTo = null; p.el.setAttribute("class", "p-person");
    if (Math.random() < 0.18) {
      const l = pick(incident(p.hood.i, p.hood.j)), o = other(l, p.hood);
      p.goingTo = o; p.tx = o.x + rnd(-40, 40); p.ty = o.y + rnd(-40, 40);
      if (!known.has(o.key)) { p.doing = "exploring past the edge of the map"; p.el.setAttribute("class", "p-explorer"); }
      else p.doing = `walking over to ${o.name}`;
      return;
    }
    const s = spotIn(p.hood); p.tx = s.x; p.ty = s.y; p.doing = "out for a walk";
  }
  function movePeople(dt) {
    for (let n = people.length - 1; n >= 0; n--) {
      const p = people[n];
      if (p.wait > 0) { p.wait -= dt; continue; }
      const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), step = (p.speed * dt) / 1000;
      if (d > step && !still()) { p.x += (dx / d) * step; p.y += (dy / d) * step; }
      else {
        p.x = p.tx; p.y = p.ty;
        if (p.kind === "crew") { if (p.report) crewArrived(p); else { p.el.remove(); people.splice(n, 1); } continue; }
        if (p.goingTo) {
          const o = p.goingTo;
          if (!known.has(o.key)) { feed(`${p.name} explored past the edge and mapped ${o.name}, ${o.type.name.toLowerCase()}.`, "brand"); markKnown(o); }
          p.hood = o;
          if (!rendered.has(o.key)) { p.el.remove(); people.splice(n, 1); continue; }   // walked off screen
        }
        p.wait = rnd(800, 6000);
        chooseNext(p);
      }
      p.el.setAttribute("cx", p.x.toFixed(1)); p.el.setAttribute("cy", p.y.toFixed(1));
    }
  }

  /* ===================== 7. Reports ===================== */
  // A report is a record: what, where, who noticed it, and when it reached
  // each step. It carries a ring of five parts that fill in as it goes.
  const COLOURS = ["var(--accent)", "var(--ijs)", "var(--nature)", "var(--care)", "var(--furniture)"];
  const STAGES = ["Noticed", "Shared", "Understood", "Planned", "Fixed"];
  const reports = [];
  let nextId = 1, followId = 0;
  const stageTime = (r) => [rnd(4, 7), rnd(3, 5), rnd(4, 6), (4 - r.sev) * rnd(3, 5) + rnd(2, 3)][r.stage] * 1000;

  function record(r) {
    const rep = { id: nextId++, stage: 0, crewOut: false, fixed: 0, mine: false, times: [Date.now()], ...r };
    rep.t = stageTime(rep);
    rep.g = add(gDyn, "g");
    rep.arcs = [0, 1, 2, 3, 4].map((k) => {
      const a0 = ((-90 + k * 72 + 6) * Math.PI) / 180, a1 = ((-90 + (k + 1) * 72 - 6) * Math.PI) / 180, R = 17;
      return add(rep.g, "path", { d: `M${(rep.x + Math.cos(a0) * R).toFixed(1)} ${(rep.y + Math.sin(a0) * R).toFixed(1)}A${R} ${R} 0 0 1 ${(rep.x + Math.cos(a1) * R).toFixed(1)} ${(rep.y + Math.sin(a1) * R).toFixed(1)}`, class: "r-seg" });
    });
    rep.pin = add(rep.g, "circle", { cx: rep.x, cy: rep.y, r: rep.mine ? 10 : 9, class: "r-pin" + (rep.mine ? " r-mine" : "") });
    paintReport(rep);
    reports.push(rep);
    S.totals.reported++; noticedAt.push(performance.now()); remember();
    return rep;
  }
  function paintReport(r) {
    r.pin.style.fill = r.fixed ? "var(--faint)" : COLOURS[r.stage];
    r.arcs.forEach((a, k) => (a.style.stroke = k <= r.stage ? COLOURS[k] : ""));
  }
  const openOn = (f) => reports.some((r) => !r.fixed && f(r));

  // Someone in the world notices something where they are, or on the way somewhere.
  function somebodyNotices() {
    const inView = people.filter((p) => p.kind === "resident" && onScreen(p));
    const pool = inView.length ? inView : people.filter((p) => p.kind === "resident");
    if (!pool.length) return null;
    const who = pick(pool), c = who.hood, d = detail(c), st = hoodState(c.key), roll = Math.random();
    const weakLinks = incident(c.i, c.j).filter((l) => linkOpen(l) && linkCond(l) < 0.75 && !openOn((r) => r.link === l));
    const probs = d.problems.filter((q) => !S.segFixed[c.key + ":" + q.idx] && !openOn((r) => r.pb === q && r.hood === c));
    let r;
    if (roll < 0.22 && weakLinks.length) {
      const l = pick(weakLinks), o = other(l, c), p = l.at(rnd(0.35, 0.65));
      r = { kind: "unsafe", link: l, sev: linkCond(l) < 0.45 ? 3 : 2, ...p, text: { road: `No safe way across the road to ${o.name}`, path: `The footpath to ${o.name} is broken and dark`, green: `The green corridor to ${o.name} is cut by a road` }[l.kind] };
    } else if (roll < 0.47 && probs.length) {
      const q = pick(probs);
      r = { kind: "unsafe", pb: q, sev: 3, x: q.x, y: q.y, text: { curb: "High curb, no way across with a wheelchair", steps: "Only steps here, no ramp", rough: "Paving too broken to roll or skate" }[q.what] };
    } else if (roll < 0.62 && !st.rd && !openOn((x) => x.busy && x.hood === c)) {
      r = { kind: "broken", busy: true, sev: 3, x: d.busy.x + rnd(-8, 8), y: d.busy.y + rnd(-8, 8), text: st.busy ? "The busy crossing is broken again" : "Crossing light broken at the busy crossing" };
    } else {
      r = { kind: pick(["broken", "broken", "unsafe", "nature"]), sev: pick([1, 2, 2, 3]), x: who.x + rnd(-15, 15), y: who.y + rnd(-15, 15) };
      r.text = { broken: pick(["Lamp out for weeks", "Bench slats broken", "Bin overflowing every weekend", "Sign knocked over", "Drain blocked with leaves", "Bike rack bent"]),
                 unsafe: pick(["Crossing too dark at night", "Tree root lifting the pavement", "Cars too fast on this street"]),
                 nature: pick(["Birds nesting in the hedge", "Bees all over the verge", "A fox den by the path", "Hedgehogs crossing here at night"]) }[r.kind];
      if (r.kind === "nature") r.sev = 1;
    }
    r.hood = c; r.by = who.name;
    const rep = record(r);
    who.wait = 2500; who.doing = `noticed: ${rep.text.toLowerCase()}`;
    feed(`${rep.by} noticed in ${c.name}: ${rep.text.toLowerCase()}.`, "brand");
    return rep;
  }

  let nextNotice = 2000;
  const noticedAt = [];
  function moveReports(dt) {
    nextNotice -= dt;
    if (nextNotice <= 0) {
      if (reports.filter((r) => !r.fixed).length < 12) {
        somebodyNotices();
        if (Math.random() < 0.15) setTimeout(somebodyNotices, rnd(500, 1800));   // sometimes two at once
      }
      nextNotice = -Math.log(1 - Math.random()) * 5500 + 1000;                      // uneven gaps
    }
    for (const r of reports) {
      if (r.fixed || r.crewOut) continue;
      r.t -= dt;
      if (r.t > 0) continue;
      if (r.stage < 3) {
        r.stage++; r.times[r.stage] = Date.now(); r.t = stageTime(r); paintReport(r);
        if (r.stage === 1) pulse(r.hood);
        if (r.stage === 3) {
          r.planner = pick(NAMES);
          if (r.busy && hoodState(r.hood.key).busy >= 2) { r.redesign = true; feed(`${r.planner} planned it in ${r.hood.name}: the busy crossing has broken three times. Redesign, not repair.`, "care"); }
          else if (r.sev === 3) feed(`${r.planner} planned it first: ${r.text.toLowerCase()}.`, "care");
        }
        stepReached(r);
      } else {                                         // planned: a crew walks out from the hub
        r.crewOut = true;
        const crew = newPerson("crew", r.hood, { ...detail(r.hood).hub });
        crew.wait = 0; crew.tx = r.x; crew.ty = r.y; crew.report = r; crew.doing = `on the way to fix: ${r.text.toLowerCase()}`;
      }
    }
    for (let n = reports.length - 1; n >= 0; n--) {    // fixed reports fade, then go
      const r = reports[n];
      if (r.fixed && performance.now() - r.fixed > 8000) { r.g.remove(); reports.splice(n, 1); }
      else if (r.fixed) r.g.setAttribute("opacity", (1 - (performance.now() - r.fixed) / 8000).toFixed(2));
    }
  }
  function crewArrived(crew) {
    const r = crew.report, c = r.hood, st = hoodState(c.key), rec = rendered.get(c.key);
    r.fixed = performance.now(); r.stage = 4; r.times[4] = Date.now(); paintReport(r);
    st.c = Math.min(1, st.c + 0.03 + 0.02 * r.sev); st.fixed++;
    if (r.link) { S.links[r.link.key] = Math.min(1, linkCond(r.link) + 0.3); paintLink(r.link); feed(`Better now: the ${KINDS[r.link.kind].word} between ${r.link.a.name} and ${r.link.b.name}.`, KINDS[r.link.kind].layer); }
    if (r.pb) { S.segFixed[c.key + ":" + r.pb.idx] = 1; const el = rec?.pb.get(r.pb.idx); if (el) el.setAttribute("class", "c-minor"); }
    if (r.busy) {
      if (r.redesign) { st.rd = 1; feed(`Redesigned in ${c.name}: the busy crossing is a raised crossing now, an open design. No more repairs needed there.`, "routes"); }
      else st.busy++;
      if (rec?.busy) drawBusy(rec);
    }
    if (!r.link && !r.redesign) feed(`Fixed in ${c.name}: ${r.text.toLowerCase().replace(/ again$/, "")}.`, "furniture");
    S.totals.fixed++; S.fixedLog.unshift({ text: r.text, where: c.name, when: Date.now() }); S.fixedLog.length = Math.min(S.fixedLog.length, 30);
    if (r.mine) { S.impact.fixed++; showImpact(); }
    paintHood(c.key); remember(); stepReached(r);
    crew.report = null; crew.tx = detail(c).hub.x; crew.ty = detail(c).hub.y; crew.doing = "heading back to the hub";
  }
  // Wear: places slowly get worse when nobody looks after them.
  setInterval(() => {
    for (const [k, rec] of rendered) {
      if (!known.has(k)) continue;
      const st = hoodState(k); st.c = Math.max(0.12, st.c - 0.006); paintHood(k);
      for (const l of owned(rec.c.i, rec.c.j)) if (linkOpen(l)) { S.links[l.key] = Math.max(0.1, linkCond(l) - 0.003); paintLink(l); }
    }
    remember();
  }, 15000);
  // Share: a ring spreads from the hub when a report arrives there.
  const pulses = [];
  function pulse(c) {
    if (still() || !rendered.get(c.key)?.detail) return;
    const h = detail(c).hub;
    pulses.push({ el: add(gThings, "circle", { cx: h.x, cy: h.y, r: 20, class: "t-pulse" }), born: performance.now() });
  }
  function livePulses(now) {
    for (let n = pulses.length - 1; n >= 0; n--) {
      const p = pulses[n], k = (now - p.born) / 1500;
      if (k >= 1) { p.el.remove(); pulses.splice(n, 1); continue; }
      p.el.setAttribute("r", (20 + k * 70).toFixed(1)); p.el.setAttribute("opacity", (1 - k).toFixed(2));
    }
  }
  function liveRings() {
    if (level === "far") return;
    for (const rec of rendered.values()) {
      if (!rec.ring) continue;
      const target = hoodState(rec.c.key).c;
      if (Math.abs(target - rec.shown) < 0.001) continue;
      rec.shown += (target - rec.shown) * (still() ? 1 : 0.06);
      drawRing(rec);
    }
  }

  /* ===================== 8. Feed ===================== */
  const feedEl = $(".feed");
  function feed(str, layer) {
    const p = document.createElement("p");
    p.textContent = str;                            // text, never HTML: visitors' words can end up here
    p.dataset.layer = layer;
    feedEl.append(p);
    while (feedEl.children.length > 3) feedEl.firstChild.remove();
    [...feedEl.children].forEach((c, i, all) => c.classList.toggle("old", i < all.length - 1));
  }

  /* ===================== 9. Camera ===================== */
  const map = $(".map");
  let vw = innerWidth, vh = innerHeight;
  const fitZoom = () => (vw <= 704 ? clamp(vw / 1050, 0.31, 0.9) : clamp(Math.min(vw / 2500, vh / 1600), 0.36, 0.9));
  const PRESET = { far: () => 0.15, mid: fitZoom, near: () => 1.25 };
  const home = core(0, 0);
  const startView = (z) => (vw <= 704 ? { x: home.x, y: home.y - 120 / z, z } : { x: home.x - 210 / z, y: home.y - 10 / z, z });
  const cam = startView(fitZoom());
  let flight = null;
  function place() { world.setAttribute("transform", `translate(${(vw / 2 - cam.x * cam.z).toFixed(1)} ${(vh / 2 - cam.y * cam.z).toFixed(1)}) scale(${cam.z.toFixed(4)})`); }
  const toWorld = (px, py) => ({ x: (px - vw / 2) / cam.z + cam.x, y: (py - vh / 2) / cam.z + cam.y });
  const onScreen = (p) => Math.abs(p.x - cam.x) < vw / 2 / cam.z && Math.abs(p.y - cam.y) < vh / 2 / cam.z;
  function flyTo(x, y, z) {
    const to = { x, y, z: z ?? cam.z };
    if (still()) { Object.assign(cam, to); flight = null; return; }
    flight = { from: { ...cam }, to, start: performance.now(), ms: 900 };
  }
  const besideCard = (x, y, z) => (vw <= 704 ? { x, y: y + (vh * 0.22) / z } : { x: x + 220 / z, y });
  // The three zoom levels: far is the masterplan, mid is a neighbourhood, near is objects.
  function setLevel() {
    const now = cam.z < 0.3 ? "far" : cam.z >= 0.95 ? "near" : "mid";
    if (now === level) return;
    level = now;
    svg.classList.remove("z-far", "z-mid", "z-near"); svg.classList.add("z-" + level);
    $$("[data-level]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.level === level)));
    if (level !== "far") for (const rec of rendered.values()) addDetail(rec);
  }
  $$("[data-level]").forEach((b) => b.addEventListener("click", () => flyTo(cam.x, cam.y, PRESET[b.dataset.level]())));

  /* ===================== 10. Cards ===================== */
  const card = $(".card");
  let openId = null, openHoodKey = null;
  const SHORTCUTS = [
    ["home", "Home", "brand"], ["how", "How it works", "brand"], ["designs", "Designs", "furniture"], ["planned", "What's planned", "brand"], ["townhall", "Work with us", "brand"],
  ];
  for (const [id, text, layer] of SHORTCUTS) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = text; b.dataset.place = id; b.dataset.layer = layer;
    b.addEventListener("click", () => {
      if (id === "home") { closeCard(); const t = startView(fitZoom()); flyTo(t.x, t.y, t.z); return; }
      showArticle(id);
    });
    $(".places").append(b);
  }
  $$("[data-open]").forEach((b) => b.addEventListener("click", () => showArticle(b.dataset.open)));
  function showArticle(id) {
    if (followId && id !== "following") stopFollow(true);
    openId = id; card.hidden = false; document.body.classList.add("card-open");
    $$(".place").forEach((a) => (a.hidden = a.id !== id));
    card.dataset.layer = document.getElementById(id).dataset.layer;
    $$(".places button").forEach((b) => b.setAttribute("aria-current", String(b.dataset.place === id)));
    svg.classList.toggle("show-plans", id === "planned");
    card.scrollTop = 0;
    refreshCard();
  }
  function closeCard() {
    card.hidden = true; openId = null; openHoodKey = null; document.body.classList.remove("card-open");
    if (mode !== "walk") $('[data-mode="walk"]').click();       // the street colours belong to the open card
    svg.classList.remove("show-plans");
    $$(".places button").forEach((b) => b.setAttribute("aria-current", "false"));
    if (followId) stopFollow();
  }
  card.querySelector(".close").addEventListener("click", closeCard);

  function list(items, tagFn, barFn) {
    const ul = document.createElement("ul"); ul.className = "list";
    for (const it of items) {
      const li = document.createElement("li"), t = document.createElement("span"), tag = document.createElement("span");
      t.textContent = it.text; tag.className = "tag"; tag.textContent = tagFn(it);
      li.append(t, tag);
      if (barFn) { const bar = document.createElement("span"); bar.className = "bar"; bar.style.width = barFn(it) + "%"; li.append(bar); }
      ul.append(li);
    }
    return ul;
  }
  const empty = (str) => { const p = document.createElement("p"); p.className = "empty"; p.textContent = str; return p; };
  const ago = (t) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
  const STATE_WORD = { weak: "needs work", fair: "fair", good: "good" };
  const STATE_LAYER = { weak: "care", fair: "brand", good: "nature" };

  // A neighbourhood's card
  function openHood(c, fly) {
    openHoodKey = c.key;
    showArticle("hood");
    if (fly) { const z = Math.max(cam.z, fitZoom()), t = besideCard(c.x, c.y, z); flyTo(t.x, t.y, z); }
  }
  function fillHood() {
    const c = core(...parseKey(openHoodKey)), st = hoodState(c.key), d = detail(c), s = stateOf(st.c);
    $(".hood-kicker").textContent = c.type.name;
    $(".hood-name").textContent = c.name;
    $(".hood-lead").textContent = c.type.lead;
    const m = $(".meter"); m.dataset.layer = STATE_LAYER[s]; m.querySelector(".meter-fill").style.width = Math.round(st.c * 100) + "%";
    $(".hood-meter-text").textContent = `Condition ${Math.round(st.c * 100)}%: ${STATE_WORD[s]}. Fixes push it up, wear pulls it down.`;
    const facts = $(".hood-facts"); facts.innerHTML = "";
    const open = reports.filter((r) => !r.fixed && r.hood === c).length;
    facts.append(...list([
      { text: "Open reports", v: String(open) }, { text: "Fixed here", v: String(st.fixed) },
      { text: "Benches", v: String(d.benches.length) }, { text: "Square for events", v: d.square ? "yes" : "no" },
      { text: "Busy crossing", v: st.rd ? "redesigned" : st.busy ? `fixed ${st.busy}×` : "worn" },
    ], (f) => f.v).children);
    const links = $(".hood-links"); links.innerHTML = "";
    links.append(list(incident(c.i, c.j).map((l) => ({ text: `${KINDS[l.kind].word[0].toUpperCase() + KINDS[l.kind].word.slice(1)} to ${other(l, c).name}`, l })),
      (it) => (linkOpen(it.l) ? STATE_WORD[stateOf(linkCond(it.l))] : "not mapped yet")));
    drawRoutes(c);
  }

  // Routes, in the neighbourhood card: which street sections work for which way of moving.
  const BAD = { walk: [], wheel: ["curb", "steps"], skate: ["rough", "steps"] };
  const MODES = [["walk", "Walking"], ["wheel", "Wheelchair"], ["skate", "Skateboard"]];
  let mode = "walk";
  function drawRoutes(c) {
    const d = detail(c), open = d.problems.filter((q) => !S.segFixed[c.key + ":" + q.idx]), n = d.segs.length;
    const blocked = (m) => open.filter((q) => BAD[m].includes(q.what)).length;
    const box = $('[data-chart="routes"]'); box.innerHTML = "";
    const s = add(box, "svg", { viewBox: "0 0 360 100", role: "img", "aria-label": "Bar chart: share of street sections that work for walking, wheelchair and skateboard here" });
    MODES.forEach(([m, name], i) => {
      const pct = Math.round(((n - blocked(m)) / n) * 100), y = 4 + i * 32;
      label(s, 0, y + 15, name, m === mode ? "ch-strong" : "ch-text", "start");
      add(s, "rect", { x: 92, y, width: 220, height: 20, rx: 4, class: "ch-track" });
      add(s, "rect", { x: 92, y, width: Math.max(4, (pct / 100) * 220), height: 20, rx: 4, class: "ch-bar", opacity: m === mode ? 1 : 0.45 });
      label(s, 360, y + 15, pct + "%", m === mode ? "ch-strong" : "ch-text", "end");
    });
    const b = blocked(mode);
    $('[data-out="routes"]').textContent = mode === "walk" ? "Every street section here works on foot. Try the other two, and look at the map."
      : b ? `${b} street section${b > 1 ? "s" : ""} here ${b > 1 ? "don't" : "doesn't"} work ${mode === "wheel" ? "in a wheelchair" : "on a skateboard"}. They're red on the map, in every neighbourhood. When a report about one gets fixed, it turns back for good.`
      : "Every street section here works now. The fixes did that.";
  }
  $$("[data-mode]").forEach((b) => b.addEventListener("click", () => {
    mode = b.dataset.mode;
    $$("[data-mode]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
    svg.classList.remove("m-walk", "m-wheel", "m-skate"); svg.classList.add("m-" + mode);
    if (openHoodKey) drawRoutes(core(...parseKey(openHoodKey)));
  }));

  // Refresh whatever the open card shows, every second.
  const priority = (r) => r.sev * (r.mine ? 1.1 : 1);
  function refreshCard() {
    if (openId === "hood" && openHoodKey) fillHood();
    if (openId === "how") {
      drawStream();
      const q = $('[data-out="queue"]'); q.innerHTML = "";
      const queue = reports.filter((r) => !r.fixed && r.stage >= 2 && !r.crewOut).sort((a, b) => priority(b) - priority(a));
      q.append(queue.length ? list(queue.map((r) => ({ text: r.text, r })), (it) => it.r.hood.name, (it) => (it.r.sev / 3) * 100) : empty("Nothing waiting right now."));
      const f = $('[data-out="fixed"]'); f.innerHTML = "";
      f.append(S.fixedLog.length ? list(S.fixedLog.slice(0, 8).map((x) => ({ text: `${x.text}, ${x.where}`, when: x.when })), (x) => ago(x.when)) : empty("Nothing fixed yet. Give it a minute."));
    }
    if (openId === "planned") listRoadmap();
  }
  setInterval(refreshCard, 1000);

  // How it works: a stream chart of how many reports are at each step, over time.
  const samples = [];
  setInterval(() => {
    const counts = [0, 0, 0, 0, 0];
    for (const r of reports) counts[r.crewOut || r.fixed ? 4 : r.stage]++;
    samples.push(counts); if (samples.length > 40) samples.shift();
  }, 3000);
  function drawStream() {
    const box = $('[data-chart="stream"]'); box.innerHTML = "";
    const s = add(box, "svg", { viewBox: "0 0 360 130", role: "img", "aria-label": "Stream chart: how many reports are at each step of the loop, over the last two minutes" });
    if (samples.length < 2) { label(s, 180, 65, "Collecting the first numbers…", "ch-text"); return; }
    const n = samples.length, max = Math.max(4, ...samples.map((c) => c.reduce((a, b) => a + b, 0)));
    const X = (i) => 10 + (i / (n - 1)) * 340, Y = (v) => 110 - (v / max) * 100;
    let lower = samples.map(() => 0);
    for (let k = 0; k < 5; k++) {
      const upper = samples.map((c, i) => lower[i] + c[k]);
      const d = upper.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1)).join("") +
                lower.map((v, i) => "L" + X(n - 1 - i).toFixed(1) + " " + Y(lower[n - 1 - i]).toFixed(1)).join("") + "Z";
      add(s, "path", { d, style: `fill: ${COLOURS[k]}`, opacity: 0.85, stroke: "var(--panel)", "stroke-width": 1.5 });
      lower = upper;
    }
    ["Noticed", "Shared", "Understood", "Planned", "Fixing"].forEach((t, k) => {
      const lx = [14, 80, 140, 222, 292][k];          // legend spacing follows the word lengths
      add(s, "circle", { cx: lx, cy: 124, r: 4, style: `fill: ${COLOURS[k]}` });
      label(s, lx + 8, 128, t, "ch-text", "start");
    });
  }

  // What's planned: each tool, where it shows up in the world, and its features.
  const ROADMAP = [
    { tool: "Community reports", layer: "brand", where: "In the world: the pins, and the ring each one carries.", items: [["The prototype on this site", "building"], ["Reports go to the community's own server", "planned"]] },
    { tool: "ijs", layer: "ijs", where: "In the world: the hub in every neighbourhood.", items: [["The server's foundation", "building"], ["Photos, notes and maps for one home", "planned"], ["For streets, clubs, libraries and research groups", "planned"]] },
    { tool: "Nature network and Routes", layer: "nature", where: "In the world: the green corridors, and the street colours when you pick a way of moving.", items: [["Collects nature data from open sources by itself", "built"], ["Every step of the analysis can be seen and checked", "built"], ["Decide what counts and how much", "building"], ["A first working version of Routes", "building"], ["Everything inside the GIS software people already use", "planned"], ["Routes anyone can use, for how they move", "planned"]] },
    { tool: "Maintenance planning", layer: "care", where: "In the world: the queue in How it works.", items: [["How to rank fixes, worked out", "building"], ["A shared way to record inspections", "planned"]] },
    { tool: "Open designs", layer: "furniture", where: "In the world: benches and redesigned crossings. Zoom in.", items: [["Benches, bins and lamps with open plans", "planned"], ["Street patterns for an open masterplan", "planned"], ["Lessons, from potholes to patching a jacket", "planned"]] },
    { tool: "Events and workshops", layer: "brand", where: "In the world: the squares.", items: [["Clean-ups, planning walks and learn-to-fix workshops", "planned"]] },
  ];
  function listRoadmap() {
    const box = $(".roadmap-list");
    if (box.childElementCount) return;
    for (const road of ROADMAP) {
      const h = document.createElement("p"); h.className = "road-tool"; h.textContent = road.tool;
      const ul = document.createElement("ul"); ul.className = "road-items"; ul.dataset.layer = road.layer;
      for (const [text, status] of road.items) { const li = document.createElement("li"); li.className = status === "built" ? "" : status; li.textContent = text; ul.append(li); }
      const w = document.createElement("p"); w.className = "road-where"; w.textContent = road.where;
      box.append(h, ul, w);
    }
  }

  // Following a report round the loop
  const STEP_TEXT = [
    (r) => `<b>Noticed</b> by ${r.by} in ${r.hood.name}.`,
    () => "<b>Shared</b> on the neighbourhood's own server, in the hub.",
    () => "<b>Understood:</b> checked against routes and nature data.",
    (r) => `<b>Planned</b>${r.planner ? ` by ${r.planner}` : ""}: the most urgent go first.${r.redesign ? " This one gets redesigned." : ""}`,
    () => "<b>Fixed</b> by a crew from the hub.",
  ];
  function startFollow() {
    let r = reports.filter((x) => !x.fixed && x.stage === 0 && onScreen(x))[0] || reports.filter((x) => !x.fixed && x.stage < 2)[0];
    if (!r) r = somebodyNotices();
    if (!r) return;
    follow(r);
    const z = Math.max(fitZoom() * 1.6, 0.6), t = besideCard(r.x, r.y, z);
    flyTo(t.x, t.y, z);
  }
  function follow(r) {
    followId = r.id;
    $(".follow-title").textContent = r.text;
    $(".follow-where").textContent = "Following a report in " + r.hood.name;
    showArticle("following"); updateFollow(r);
  }
  function updateFollow(r) {
    // the step texts contain only our own words plus names from our lists, never visitor text
    $(".follow-steps").innerHTML = STEP_TEXT.map((f, i) => `<li class="${i <= r.stage ? "done" : ""}"><span>${f(r)}</span></li>`).join("");
  }
  function stepReached(r) {
    if (r.id === followId) updateFollow(r);
    if (r.mine && r.stage < 4) feed(`Your report: ${STAGES[r.stage].toLowerCase()}.`, "brand");
  }
  function stopFollow(keepCard) { followId = 0; if (!keepCard && openId === "following") closeCard(); }
  $(".follow").addEventListener("click", startFollow);
  $(".stop-follow").addEventListener("click", () => stopFollow());

  /* ===================== 11. Visitors ===================== */
  function showImpact() {
    const el = $(".impact");
    el.hidden = !S.impact.added;
    el.innerHTML = `Your impact: <b>${S.impact.added}</b> reported, <b>${S.impact.fixed}</b> fixed`;
  }
  const showStats = () => ($(".stats-text").textContent = `Your area: ${known.size} neighbourhoods mapped, ${S.totals.reported} records, ${S.totals.fixed} fixes. Visit ${S.visits}.`);
  setInterval(showStats, 2000);
  // Start fresh: two clicks, because pop-up confirms are blocked in some viewers.
  let armed = 0;
  $(".fresh").addEventListener("click", () => {
    const b = $(".fresh");
    if (performance.now() - armed > 4000) { armed = performance.now(); b.textContent = "Click again to reset your area"; setTimeout(() => (b.textContent = "Start fresh"), 4000); return; }
    try { localStorage.removeItem(KEY); } catch { /* fine */ }
    dirty = false; location.reload();
  });

  const form = $(".report-form");
  let draft = null, draftKind = "unsafe";
  $$("[data-kind]").forEach((b) => b.addEventListener("click", () => {
    draftKind = b.dataset.kind;
    $$("[data-kind]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
  }));
  function openForm(px, py, at, hood) {
    draft = { at, hood }; form.hidden = false;
    form.style.transform = `translate(${clamp(px + 14, 8, vw - form.offsetWidth - 8)}px, ${clamp(py - form.offsetHeight / 2, 8, vh - form.offsetHeight - 60)}px)`;
    $("#report-text").value = ""; $("#report-text").focus();
  }
  const closeForm = () => { form.hidden = true; draft = null; };
  form.querySelector(".cancel").addEventListener("click", closeForm);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!draft) return;
    const words = $("#report-text").value.trim() || { unsafe: "Something unsafe here", broken: "Something broken here", nature: "Wildlife seen here" }[draftKind];
    const r = record({ kind: draftKind, sev: draftKind === "unsafe" ? 3 : draftKind === "broken" ? 2 : 1, ...draft.at, hood: draft.hood, text: words, mine: true, by: "you" });
    S.impact.added++; showImpact(); remember();
    feed(`Your report in ${draft.hood.name}: noticed. Watch its ring fill in.`, "brand");
    closeForm(); follow(r);
  });

  $(".idea-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = $("#idea-text").value.trim();
    if (!v) return;
    S.ideas.push(v.slice(0, 60)); remember();
    $("#idea-text").value = ""; listIdeas();
  });
  function listIdeas() {
    const box = $(".ideas-out"); box.innerHTML = "";
    if (!S.ideas.length) return;
    const ul = document.createElement("ul"); ul.className = "road-items"; ul.dataset.layer = "brand";
    for (const i of S.ideas) { const li = document.createElement("li"); li.className = "planned"; li.textContent = i; ul.append(li); }
    const a = document.createElement("a"); a.className = "btn"; a.textContent = "Email your ideas to us";
    a.href = `mailto:${CONTACT}?subject=${encodeURIComponent("Ideas for Open Source Outside")}&body=${encodeURIComponent(S.ideas.map((i) => "- " + i).join("\n"))}`;
    const note = document.createElement("p"); note.className = "small"; note.textContent = "Your ideas stay in your browser until you send them.";
    box.append(ul, a, note);
  }

  /* ===================== 12. Input ===================== */
  // What is under a point on screen? Worked out from coordinates, nearest first.
  function whatIsAt(px, py) {
    const p = toWorld(px, py), reach = (n) => Math.max(n, n * 0.6 / cam.z);
    if (level !== "far") {
      const r = reports.find((x) => !x.fixed && dist(x, p) < reach(18));
      if (r) return { report: r };
      const who = people.find((q) => dist(q, p) < reach(12));
      if (who) return { person: who };
    }
    const c = hoodAt(p), rec = c && rendered.get(c.key);
    if (c && known.has(c.key) && level === "far") return { hood: c, open: true };
    if (rec?.detail) {
      if (Math.abs(p.x - c.x) < rec.nameW / 2 + 60 && Math.abs(p.y - rec.nameY + 12) < 34) return { hood: c, open: true };
      const d = detail(c), st = hoodState(c.key);
      if (d.square && dist(p, d.square) < d.square.r) return { square: c };
      if (dist(p, d.hub) < reach(30)) return { hub: c };
      if (dist(p, d.busy) < reach(28)) return { busy: c, rd: st.rd, n: st.busy };
      if (d.benches.some((b) => dist(p, b) < reach(16))) return { bench: c };
      const q = d.problems.find((x) => !S.segFixed[c.key + ":" + x.idx] && dist(p, x) < reach(14));
      if (q && mode !== "walk" && BAD[mode].includes(q.what)) return { pb: q };
    }
    for (const { l } of linkEls.values()) for (let t = 0.05; t < 1; t += 0.075) if (dist(l.at(t), p) < reach(16)) return { link: l };
    if (c && !known.has(c.key)) return { unknown: c };
    if (c) return { hood: c, at: p };
    return {};
  }
  const PB_WORDS = { curb: "High curb: a dead end in a wheelchair", steps: "Steps, no ramp", rough: "Broken paving: no good for wheels" };
  function describe(hit) {
    if (hit.report) return `${hit.report.text}. ${STAGES[hit.report.stage]}, in ${hit.report.hood.name}. Noticed by ${hit.report.by}.`;
    if (hit.person) return hit.person.kind === "crew" ? `A crew, ${hit.person.doing}` : `${hit.person.name}, ${hit.person.doing}`;
    if (hit.open) return `${hit.hood.name}: open it`;
    if (hit.square) return "A square. Click for events and workshops.";
    if (hit.hub) return `${hit.hub.name}'s hub: the neighbourhood's own ijs server, its tools and its crew. Reports are shared and planned here.`;
    if (hit.busy) return hit.rd ? "A raised crossing, redesigned because it kept breaking. Click for the open design." : `A busy crossing${hit.n ? `, fixed ${hit.n}×` : ""}. If it keeps breaking, it gets redesigned.`;
    if (hit.bench) return "A bench. Click for its open design.";
    if (hit.pb) return PB_WORDS[hit.pb.what];
    if (hit.link) return linkOpen(hit.link) ? `The ${KINDS[hit.link.kind].word} between ${hit.link.a.name} and ${hit.link.b.name}: ${STATE_WORD[stateOf(linkCond(hit.link))]}.` : `A ${KINDS[hit.link.kind].word} into a neighbourhood nobody has mapped yet.`;
    if (hit.unknown) return "Not mapped yet. Someone has to explore it first.";
    return "";
  }

  const pointers = new Map();
  let down = null, dragged = false, pinch = 0;
  function zoomAt(px, py, f) {
    const before = toWorld(px, py);
    cam.z = clamp(cam.z * f, 0.1, 2.6);
    const after = toWorld(px, py);
    cam.x += before.x - after.x; cam.y += before.y - after.y; flight = null;
  }
  map.addEventListener("pointerdown", (e) => {
    map.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { down = { x: e.clientX, y: e.clientY }; dragged = false; }
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  map.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) {
      const hit = whatIsAt(e.clientX, e.clientY), say = describe(hit);
      if (say) showTip(say, e.clientX, e.clientY); else hideTip();
      map.style.cursor = say ? "pointer" : "";
      return;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch); pinch = d; dragged = true; return;
    }
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { dragged = true; map.classList.add("dragging"); hideTip(); }
    if (dragged) { cam.x -= (e.clientX - prev.x) / cam.z; cam.y -= (e.clientY - prev.y) / cam.z; flight = null; if (followId) stopFollow(); }
  });
  map.addEventListener("pointerup", (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
    map.classList.remove("dragging");
    if (pointers.size || dragged || !down) return;
    down = null;
    closeForm();
    act(whatIsAt(e.clientX, e.clientY), e.clientX, e.clientY);
  });
  function act(hit, px, py) {
    if (hit.report) { follow(hit.report); return; }
    if (hit.open) { openHood(hit.hood, true); if (level === "far") { const t = besideCard(hit.hood.x, hit.hood.y, fitZoom()); flyTo(t.x, t.y, fitZoom()); } return; }
    if (hit.square) return showArticle("square");
    if (hit.bench) return showArticle("design-bench");
    if (hit.busy && hit.rd) return showArticle("design-crossing");
    if (hit.hub) return showArticle("how");
    const say = describe(hit);
    if (hit.at) return openForm(px, py, hit.at, hit.hood);
    if (say) showTip(say, px, py, 2500);
  }
  map.addEventListener("pointercancel", (e) => { pointers.delete(e.pointerId); pinch = 0; map.classList.remove("dragging"); });
  map.addEventListener("wheel", (e) => { e.preventDefault(); closeForm(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  map.addEventListener("keydown", (e) => {
    const s = 70 / cam.z, moves = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] };
    if (moves[e.key]) { e.preventDefault(); cam.x += moves[e.key][0]; cam.y += moves[e.key][1]; flight = null; }
    if (e.key === "+" || e.key === "=") zoomAt(vw / 2, vh / 2, 1.25);
    if (e.key === "-") zoomAt(vw / 2, vh / 2, 0.8);
    if (e.key === "Enter") act(whatIsAt(vw / 2, vh / 2), vw / 2, vh / 2);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!form.hidden) closeForm(); else closeCard(); } });
  addEventListener("resize", () => { vw = innerWidth; vh = innerHeight; updateVisible(true); });

  /* ===================== 13. Running ===================== */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(100, now - last); last = now;
    if (flight) {
      const t = Math.min(1, (now - flight.start) / flight.ms), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      for (const k of ["x", "y", "z"]) cam[k] = flight.from[k] + (flight.to[k] - flight.from[k]) * e;
      if (t >= 1) flight = null;
    }
    if (followId && !flight) {
      const r = reports.find((x) => x.id === followId);
      if (!r) stopFollow();
      else {
        const crew = people.find((q) => q.report === r), p = crew || r, t = besideCard(p.x, p.y, cam.z), k = still() ? 1 : 0.05;
        cam.x += (t.x - cam.x) * k; cam.y += (t.y - cam.y) * k;
        if (r.fixed && performance.now() - r.fixed > 4000) { feed("That's the loop. Click inside any neighbourhood to add your own report.", "brand"); stopFollow(); }
      }
    }
    setLevel(); updateVisible();
    if (!document.hidden) { movePeople(dt); moveReports(dt); }
    livePulses(now); liveRings();
    place();
    requestAnimationFrame(frame);
  }

  // Start-up: the remembered area, its people, and a few reports already on their way.
  svg.classList.add("z-mid", "m-walk");
  setLevel(); updateVisible(true);
  for (const p of people) chooseNext(p);
  for (const st of [0, 1, 2]) { const r = somebodyNotices(); if (r) { r.stage = st; r.t = stageTime(r); paintReport(r); } }
  showImpact(); showStats(); listIdeas();
  feed(S.visits > 1 ? `Welcome back. ${known.size} neighbourhoods mapped so far.` : "Zoom out for the masterplan, zoom in to see how things are made.", "brand");
  place();
  requestAnimationFrame(frame);
}
