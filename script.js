/*
  Open Source Outside: the city, version 2. See PLAN.md for the decisions.

  The idea in one breath: people wander a city that grows from what they
  record. Someone notices something, the report travels the loop road
  (Notice, Share, Understand, Plan, Fix), a crew walks out and fixes it,
  and every graphic is calculated from the list of reports.

  Parts, in order:
   1. Helpers        small tools used everywhere
   2. Memory         what this browser remembers between visits
   3. Theme          the round light/dark button
   4. Layout         districts, the loop road, places
   5. Drawing        the city, drawn once into #world and shown 9 times
   6. Growth         which part of the city is mapped, and growing it
   7. People         residents, explorers and crews
   8. Reports        records, travelling the loop, getting fixed
   9. Live graphics  the small charts inside the districts
  10. Feed           the live lines at the bottom left
  11. Camera         moving, zooming, following
  12. Cards          places, charts in cards, the roadmap, following
  13. Visitors       your reports, ideas, start fresh
  14. Input          mouse, touch, keyboard
  15. Running        the animation loop and start-up

  Built into the browser: document, createElementNS, setAttribute,
  requestAnimationFrame, addEventListener, localStorage, matchMedia, Math.
  Every other name is ours. All of it sits inside { } so our names can't
  clash with anything else.
*/
{
  /* ===================== 1. Helpers ===================== */
  const CONTACT = "hello@opensourceoutside.org";     // also in index.html: replace both
  const NS = "http://www.w3.org/2000/svg";
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  function add(parent, tag, attrs = {}) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    parent.append(el);
    return el;
  }
  const label = (parent, x, y, str, cls, anchor = "middle") => { const t = add(parent, "text", { x, y, class: cls, "text-anchor": anchor }); t.textContent = str; return t; };
  // Repeatable random numbers for the layout: the same city shape every visit.
  function mulberry32(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const R = mulberry32(42);
  function blob(cx, cy, r, wobble, seed) {
    const n = 10, pts = [];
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
  // Everything this browser remembers about its city, in one object, saved
  // as JSON in localStorage. Wrapped in try: some browsers block storage.
  const KEY = "oso-city-v2";
  const fresh = () => ({ patches: [], heat: [], fixedLog: [], totals: { reported: 0, fixed: 0 }, corner: { repairs: 0, redesigned: false },
                         fixedSegs: [], gapFixed: false, ideas: [], impact: { added: 0, fixed: 0 }, visits: 0 });
  let S;
  try { S = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { S = fresh(); }
  S.visits++;
  let dirty = true;
  const remember = () => { dirty = true; };
  setInterval(() => { if (!dirty) return; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* not saved */ } dirty = false; }, 3000);

  /* ===================== 3. Theme ===================== */
  const root = document.documentElement;
  try { const t = localStorage.getItem("oso-theme"); if (t) root.dataset.theme = JSON.parse(t); } catch { /* follow the system */ }
  $(".theme").addEventListener("click", () => {
    const now = root.dataset.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    root.dataset.theme = now === "light" ? "dark" : "light";
    try { localStorage.setItem("oso-theme", JSON.stringify(root.dataset.theme)); } catch { /* fine */ }
  });

  /* ===================== 4. Layout ===================== */
  // The city is 3000 by 2000 and repeats in every direction.
  const W = 3000, H = 2000, C = { x: 1500, y: 1000 };
  // Five districts round the centre, at slightly irregular angles and distances,
  // so the loop is a real road shape and not a perfect oval.
  const DISTRICTS = [
    { id: "notice", name: "Notice", tool: "Community reports", layer: "brand", status: "next", deg: -95 },
    { id: "share", name: "Share", tool: "ijs", layer: "ijs", status: "next", deg: -18 },
    { id: "understand", name: "Understand", tool: "Routes, Nature network", layer: "nature", status: "now", deg: 52 },
    { id: "plan", name: "Plan", tool: "Maintenance planning", layer: "care", status: "later", deg: 132 },
    { id: "fix", name: "Fix", tool: "Repairs, open furniture", layer: "furniture", status: "later", deg: 205 },
  ].map((d, i) => {
    const a = (d.deg * Math.PI) / 180, rr = [330, 400, 360, 340, 380][i];
    const road = { x: C.x + Math.cos(a) * rr * 1.35, y: C.y + Math.sin(a) * rr };
    return { ...d, a, road, x: C.x + Math.cos(a) * (rr * 1.35 + 230), y: C.y + Math.sin(a) * (rr + 190), r: 165 };
  });
  const COLOURS = ["var(--accent)", "var(--ijs)", "var(--nature)", "var(--care)", "var(--furniture)"];

  // The loop road: a smooth closed curve through the five road points and a
  // wobbly point between each pair (Catmull-Rom curve), sampled into many
  // small steps so things can travel along it.
  const loop = [];
  {
    const ctrl = [];
    DISTRICTS.forEach((d, i) => {
      const n = DISTRICTS[(i + 1) % 5];
      ctrl.push(d.road);
      ctrl.push({ x: (d.road.x + n.road.x) / 2 + (R() - 0.5) * 120, y: (d.road.y + n.road.y) / 2 + (R() - 0.5) * 120 });
    });
    const N = ctrl.length;
    for (let i = 0; i < N; i++) {
      const p0 = ctrl[(i - 1 + N) % N], p1 = ctrl[i], p2 = ctrl[(i + 1) % N], p3 = ctrl[(i + 2) % N];
      for (let s = 0; s < 40; s++) {
        const t = s / 40, t2 = t * t, t3 = t2 * t;
        const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
        loop.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y), ctrl: s === 0 && i % 2 === 0 ? i / 2 : -1 });
      }
    }
  }
  // Distance along the loop, so "40% of the way round" means something.
  let total = 0;
  loop.forEach((p, i) => { if (i) total += Math.hypot(p.x - loop[i - 1].x, p.y - loop[i - 1].y); p.len = total; });
  total += Math.hypot(loop[0].x - loop[loop.length - 1].x, loop[0].y - loop[loop.length - 1].y);
  DISTRICTS.forEach((d) => { d.f = loop.find((p) => p.ctrl === DISTRICTS.indexOf(d)).len / total; });
  // The point at fraction f (0 to 1) round the loop.
  function along(f) {
    const L = mod(f, 1) * total;
    let lo = 0, hi = loop.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (loop[m].len <= L) lo = m; else hi = m - 1; }
    const a = loop[lo], b = loop[(lo + 1) % loop.length], seg = (b.len || total) - a.len;
    const k = seg > 0 ? (L - a.len) / seg : 0;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
  }

  const SQUARE = { x: C.x - 40, y: C.y - 70, r: 110 };
  const HALL = { x: C.x + 60, y: C.y + 190, w: 160, h: 86 };
  const CORNER = { x: C.x - 330, y: C.y + 130 };
  const PLACES = [
    ...DISTRICTS.map((d) => ({ id: d.id, x: d.x, y: d.y, hit: (p) => Math.hypot(p.x - d.x, p.y - d.y) < d.r })),
    { id: "square", x: SQUARE.x, y: SQUARE.y, hit: (p) => Math.hypot(p.x - SQUARE.x, p.y - SQUARE.y) < SQUARE.r },
    { id: "townhall", x: HALL.x, y: HALL.y, hit: (p) => Math.abs(p.x - HALL.x) < HALL.w / 2 + 10 && Math.abs(p.y - HALL.y) < HALL.h / 2 + 30 },
    { id: "planned", x: C.x, y: C.y, hit: () => false },
  ];

  // The roadmap, as plots beside the district each feature belongs to.
  // [short label, longer description, built | building | planned]
  const ROADMAP = {
    understand: { tool: "Nature network and Routes", items: [["Data collection", "Collects nature data from open sources by itself", "built"], ["Visible analysis", "Every step of the analysis can be seen and checked", "built"], ["Choose what matters", "Decide what counts and how much", "building"], ["Routes prototype", "A first working version of Routes", "building"], ["QGIS plugin", "Everything inside the GIS software people already use", "planned"], ["Navigation app", "Routes anyone can use, for how they move", "planned"]] },
    notice: { tool: "Community reports", items: [["Reports on a map", "The prototype on this site", "building"], ["To your server", "Reports go to the community's own server", "planned"]] },
    share: { tool: "ijs", items: [["Base system", "The server's foundation", "building"], ["One home", "Photos, notes and maps for one home", "planned"], ["Libraries", "For streets, clubs, libraries and research groups", "planned"]] },
    plan: { tool: "Maintenance planning", items: [["The method", "How to rank fixes, worked out", "building"], ["Inspections", "A shared way to record inspections", "planned"]] },
    fix: { tool: "Open street furniture", items: [["Open designs", "Benches, bins and lamps with open plans", "planned"]] },
    square: { tool: "Events and workshops", items: [["First events", "Clean-ups, planning walks and learn-to-fix workshops", "planned"]] },
  };

  /* ===================== 5. Drawing ===================== */
  const svg = $(".map-svg");
  const defs = add(svg, "defs");
  {
    const p1 = add(defs, "pattern", { id: "scaffold", width: 8, height: 8, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" });
    add(p1, "line", { x1: 0, y1: 0, x2: 0, y2: 8, style: "stroke: var(--faint)", "stroke-width": 2 });
    const p2 = add(defs, "pattern", { id: "unmapped", width: 36, height: 36, patternUnits: "userSpaceOnUse" });
    add(p2, "circle", { cx: 18, cy: 18, r: 1.6, style: "fill: var(--faint)", opacity: 0.6 });
  }
  const knownClip = add(defs, "clipPath", { id: "known" });   // filled with circles in part 6
  const world = add(defs, "g", { id: "world" });
  const tiles = add(svg, "g");
  const copies = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) copies.push({ dx, dy, el: add(tiles, "use", { href: "#world" }) });

  // Unmapped ground first: a quiet dot grid everywhere.
  add(world, "rect", { x: -200, y: -200, width: W + 400, height: H + 400, class: "c-unmapped" });
  // The mapped city: only shows inside the known area (the clip).
  const mapped = add(world, "g", { "clip-path": "url(#known)" });
  add(mapped, "rect", { x: -200, y: -200, width: W + 400, height: H + 400, style: "fill: var(--ground)" });
  for (let n = 0; n < 20; n++) {
    const cx = R() * W, cy = R() * H, r = 280 + R() * 180, angle = R() * Math.PI, step = 42 + R() * 24;
    const id = "grid-" + n;
    add(add(defs, "clipPath", { id }), "path", { d: blob(cx, cy, r, 0.22, n + 3) });
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const at = (u, v) => `${(cx + u * cos - v * sin).toFixed(1)} ${(cy + u * sin + v * cos).toFixed(1)}`;
    let d = "";
    for (const across of [false, true])
      for (let a = -r * 1.3; a <= r * 1.3; a += step) {
        const off = a + (R() - 0.5) * step * 0.3;
        for (let b = -r * 1.3; b < r * 1.3; b += step) {
          if (R() < 0.14) continue;
          d += across ? `M${at(off, b)}L${at(off, b + step)}` : `M${at(b, off)}L${at(b + step, off)}`;
        }
      }
    add(mapped, "path", { d, class: "c-minor", "clip-path": `url(#${id})` });
  }
  for (let i = 0; i < 9; i++) add(mapped, "path", { d: blob(R() * W, R() * H, 70 + R() * 80, 0.25, i + 9), class: "c-park" });
  {
    // A river and two main roads. Whole waves fit into the city's size, so the repeat is seamless.
    const y = (x) => 1880 + 50 * Math.sin((x / W) * Math.PI * 4);
    let top = "", bot = "";
    for (let x = -60; x <= W + 60; x += 30) { top += (top ? "L" : "M") + x + " " + (y(x) - 34).toFixed(1); bot = "L" + x + " " + (y(x) + 34).toFixed(1) + bot; }
    add(mapped, "path", { d: top + bot + "Z", class: "c-water" });
    let r1 = "", r2 = "";
    for (let x = -60; x <= W + 60; x += 30) r1 += (r1 ? "L" : "M") + x + " " + (120 + 40 * Math.sin((x / W) * Math.PI * 2)).toFixed(1);
    for (let yy = -60; yy <= H + 60; yy += 30) r2 += (r2 ? "L" : "M") + (80 + 40 * Math.sin((yy / H) * Math.PI * 2)).toFixed(1) + " " + yy;
    add(mapped, "path", { d: r1, class: "c-major" });
    add(mapped, "path", { d: r2, class: "c-major" });
  }
  // Where reports have been made before: a faint warm glow that builds up (part 9).
  const heatG = add(mapped, "g");
  const edgeG = add(world, "g");                    // the dotted edge of the mapped area

  // The loop road
  {
    const d = loop.map((p, i) => (i ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1)).join("") + "Z";
    add(world, "path", { d, class: "c-loop" });
    add(world, "path", { d, class: "c-loop-line" });
  }

  // The districts, each with its live graphic (filled in part 9)
  const G = {};                                     // live graphic pieces, by district
  const understandBits = { segs: [], gap: null, link: null, gapAt: null };
  const plotsG = add(world, "g");
  const plotBoxes = [];                             // for tooltips
  for (const [i, d] of DISTRICTS.entries()) {
    const g = add(world, "g", { "data-layer": d.layer });
    add(g, "line", { x1: d.road.x, y1: d.road.y, x2: d.road.x + (d.x - d.road.x) * 0.45, y2: d.road.y + (d.y - d.road.y) * 0.45, class: "c-loop" });
    add(g, "path", { d: blob(d.x, d.y, d.r, 0.12, i + 2), class: "d-area " + d.status });
    label(g, d.x, d.y - 92, d.name, "d-name");
    label(g, d.x, d.y - 66, d.tool, "d-tool");
    const x = d.x, y = d.y + 15;
    if (d.id === "notice") {                       // sparkline: reports per moment, last few minutes
      add(g, "line", { x1: x - 100, x2: x + 100, y1: y + 40, y2: y + 40, class: "g-base" });
      G.spark = add(g, "path", { class: "g-line" });
      G.sparkText = label(g, x, y + 70, "", "d-label");
    }
    if (d.id === "share") {                        // homes, their server, and pulses as reports arrive
      G.hub = { x: x + 62, y: y + 5 };
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
        const hx = x - 95 + c * 40, hy = y - 38 + r * 40;
        add(g, "line", { x1: hx, y1: hy, x2: G.hub.x, y2: G.hub.y, class: "x-share" });
        add(g, "rect", { x: hx - 11, y: hy - 11, width: 22, height: 22, rx: 3, class: "x-home" });
      }
      G.pulses = add(g, "g");
      add(g, "rect", { x: G.hub.x - 17, y: G.hub.y - 17, width: 34, height: 34, rx: 9, class: "x-hub" });
      G.shareText = label(g, x, y + 92, "", "d-label");
    }
    if (d.id === "understand") {                   // streets, green spaces, and the accessibility ring
      const nodes = [];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) nodes.push({ x: x - 120 + c * 58 + (R() - 0.5) * 12, y: y - 48 + r * 50 + (R() - 0.5) * 10 });
      const what = { 1: "curb", 4: "steps", 8: "curb", 10: "rough" };
      let k = 0;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
        const here = r * 3 + c;
        for (const there of [c < 2 ? here + 1 : -1, r < 2 ? here + 3 : -1]) {
          if (there < 0) continue;
          const el = add(g, "line", { x1: nodes[here].x, y1: nodes[here].y, x2: nodes[there].x, y2: nodes[there].y, class: "x-seg" });
          understandBits.segs.push({ el, what: S.fixedSegs.includes(k) ? "" : what[k] || "", i: k, x: (nodes[here].x + nodes[there].x) / 2, y: (nodes[here].y + nodes[there].y) / 2 });
          k++;
        }
      }
      for (const n of nodes) add(g, "circle", { cx: n.x, cy: n.y, r: 4.5, class: "x-node" });
      G.ring = { x: x + 70, y: y - 10, r: 34 };
      add(g, "circle", { cx: G.ring.x, cy: G.ring.y, r: G.ring.r, class: "g-ring-bg" });
      G.ringArc = add(g, "path", { class: "g-ring" });
      G.ringText = label(g, G.ring.x, G.ring.y + 7, "", "g-ring-text");
      label(g, G.ring.x, G.ring.y + 56, "wheelchair-ready", "d-label");
      const a = { x: x - 40, y: y + 85 }, b = { x: x + 30, y: y + 95 }, c = { x: x + 95, y: y + 62 };
      understandBits.link = add(g, "line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "x-link" });
      understandBits.gap = add(g, "line", { x1: b.x, y1: b.y, x2: c.x, y2: c.y, class: S.gapFixed ? "x-link" : "x-gap" });
      understandBits.gapAt = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
      for (const p of [a, b, c]) add(g, "path", { d: blob(p.x, p.y, 17, 0.15, p.x), class: "x-patch" });
    }
    if (d.id === "plan") {                         // the queue: bars that reorder as urgent things arrive
      add(g, "rect", { x: x - 95, y: y - 45, width: 190, height: 120, rx: 6, class: "x-depot" });
      G.bars = [0, 1, 2, 3].map(() => ({ el: add(g, "rect", { x: x - 80, height: 16, rx: 4, class: "g-bar", width: 0 }), y: y - 30, w: 0, ty: y - 30, tw: 0 }));
      G.planBase = { x: x - 80, y: y - 30 };
      G.planText = label(g, x, y + 100, "", "d-label");
    }
    if (d.id === "fix") {                          // a timeline: one dot per fix, newest on the right
      add(g, "line", { x1: x - 110, x2: x + 110, y1: y + 10, y2: y + 10, class: "g-base" });
      G.timeline = { x, y: y + 10, g: add(g, "g") };
      for (const [bx, by] of [[-60, -40], [60, -40]])
        add(g, "path", { d: `M${x + bx - 22} ${y + by} H${x + bx + 22} M${x + bx - 22} ${y + by - 8} H${x + bx + 22} M${x + bx - 16} ${y + by} v11 M${x + bx + 16} ${y + by} v11`, class: "x-bench" });
      G.fixText = label(g, x, y + 50, "", "d-label");
    }
  }

  // Roadmap plots: an arc of small plots on the outer side of each district.
  function drawPlots() {
    plotsG.innerHTML = ""; plotBoxes.length = 0;
    const homes = { ...Object.fromEntries(DISTRICTS.map((d) => [d.id, d])), square: { ...SQUARE, a: -2.3, r: SQUARE.r - 40, layer: "brand" } };
    for (const [id, road] of Object.entries(ROADMAP)) {
      const d = homes[id], items = road.items;
      const base = Math.atan2(d.y - C.y, d.x - C.x);
      items.forEach(([short, long, status], k) => {
        const a = base + (k - (items.length - 1) / 2) * 0.34, dist = d.r + 62;
        const px = d.x + Math.cos(a) * dist, py = d.y + Math.sin(a) * dist;
        const g = add(plotsG, "g", { "data-layer": d.layer || DISTRICTS.find((q) => q.id === id)?.layer || "brand" });
        add(g, "rect", { x: px - 34, y: py - 20, width: 68, height: 40, rx: 4, class: `plot ${status}` });
        label(g, px, py + 34, short, "plot-label");
        plotBoxes.push({ x: px - 34, y: py - 20, w: 68, h: 40, say: `${road.tool}: ${long}. ${{ built: "Built", building: "Being built", planned: "Planned" }[status]}.` });
      });
    }
    // Visitors' ideas: dotted plots by the square
    S.ideas.slice(-6).forEach((idea, k) => {
      const a = 2.6 + k * 0.3, px = SQUARE.x + Math.cos(a) * (SQUARE.r + 55), py = SQUARE.y + Math.sin(a) * (SQUARE.r + 55);
      const g = add(plotsG, "g", { "data-layer": "brand" });
      add(g, "rect", { x: px - 26, y: py - 16, width: 52, height: 32, rx: 4, class: "plot planned" });
      plotBoxes.push({ x: px - 26, y: py - 16, w: 52, h: 32, say: `A visitor's idea: ${idea}` });
    });
  }

  // The square, the town hall, the busy corner
  {
    const g = add(world, "g");
    add(g, "circle", { cx: SQUARE.x, cy: SQUARE.y, r: SQUARE.r, class: "x-plaza" });
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; add(g, "circle", { cx: SQUARE.x + Math.cos(a) * (SQUARE.r - 20), cy: SQUARE.y + Math.sin(a) * (SQUARE.r - 20), r: 9, class: "x-tree" }); }
    add(g, "rect", { x: SQUARE.x - 16, y: SQUARE.y - 22, width: 32, height: 30, rx: 4, class: "x-event" });
    label(g, SQUARE.x, SQUARE.y + 34, "The square", "d-tool");
    label(g, SQUARE.x, SQUARE.y + 52, "Example event", "d-label");
    add(g, "path", { d: `M${HALL.x - HALL.w / 2} ${HALL.y - HALL.h / 2} L${HALL.x} ${HALL.y - HALL.h / 2 - 32} L${HALL.x + HALL.w / 2} ${HALL.y - HALL.h / 2} Z`, class: "x-hall" });
    add(g, "rect", { x: HALL.x - HALL.w / 2, y: HALL.y - HALL.h / 2, width: HALL.w, height: HALL.h, class: "x-hall" });
    for (let i = 0; i < 5; i++) add(g, "line", { x1: HALL.x - 56 + i * 28, x2: HALL.x - 56 + i * 28, y1: HALL.y - 28, y2: HALL.y + 33, style: "stroke: var(--accent)", "stroke-width": 3 });
    label(g, HALL.x, HALL.y + HALL.h / 2 + 24, "Town hall", "d-tool");
  }
  const corner = { g: add(world, "g") };
  add(corner.g, "path", { d: `M${CORNER.x - 90} ${CORNER.y - 20} L${CORNER.x + 90} ${CORNER.y + 20} M${CORNER.x - 25} ${CORNER.y - 90} L${CORNER.x + 25} ${CORNER.y + 90}`, class: "c-major" });
  corner.ring = add(corner.g, "circle", { cx: CORNER.x, cy: CORNER.y, r: 34, class: "x-corner" });
  corner.text = label(corner.g, CORNER.x, CORNER.y + 58, "A busy corner", "d-label");
  function redesignCorner() {
    corner.ring.setAttribute("class", "x-corner done"); corner.ring.setAttribute("r", 46);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; add(corner.g, "circle", { cx: CORNER.x + Math.cos(a) * 46, cy: CORNER.y + Math.sin(a) * 46, r: 8, class: "x-tree" }); }
    corner.text.textContent = "Redesigned: a raised crossing";
  }
  if (S.corner.redesigned) redesignCorner();

  // People and reports live on top of everything.
  const dyn = add(world, "g");

  /* ===================== 6. Growth ===================== */
  // The mapped area is a set of circles ("patches"). It starts as a core
  // around the loop and grows wherever people record or explore.
  if (!S.patches.length) {
    S.patches.push([C.x, C.y, 560]);
    for (const d of DISTRICTS) S.patches.push([Math.round(d.x), Math.round(d.y), 250]);
  }
  function drawKnown() {
    knownClip.innerHTML = ""; edgeG.innerHTML = "";
    for (const [x, y, r] of S.patches) { add(knownClip, "circle", { cx: x, cy: y, r }); add(edgeG, "circle", { cx: x, cy: y, r, class: "c-edge" }); }
  }
  const isKnown = (p, margin = 0) => S.patches.some(([x, y, r]) => Math.hypot(p.x - x, p.y - y) < r - margin);
  // Grow at a point: add a patch there if it isn't mapped yet (or barely).
  function grow(p, r) {
    if (isKnown(p, 60) || S.patches.length > 420) return false;
    S.patches.push([Math.round(mod(p.x, W)), Math.round(mod(p.y, H)), Math.round(r)]);
    add(knownClip, "circle", { cx: mod(p.x, W), cy: mod(p.y, H), r });
    add(edgeG, "circle", { cx: mod(p.x, W), cy: mod(p.y, H), r, class: "c-edge" });
    remember();
    return true;
  }
  // A spot just past the edge, in a random direction: where explorers head.
  function edgeSpot() {
    for (let i = 0; i < 40; i++) {
      const [x, y, r] = pick(S.patches), a = rnd(0, Math.PI * 2), p = { x: x + Math.cos(a) * (r + rnd(40, 140)), y: y + Math.sin(a) * (r + rnd(40, 140)) };
      if (!isKnown(p)) return p;
    }
    return { x: C.x + rnd(-700, 700), y: C.y + rnd(-500, 500) };
  }
  const knownSpot = () => { const [x, y, r] = pick(S.patches), a = rnd(0, Math.PI * 2), d = Math.sqrt(Math.random()) * r * 0.85; return { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d }; };

  /* ===================== 7. People ===================== */
  // Residents wander from place to place, pausing now and then. Some go
  // exploring past the edge of the map and map it. Crews come out of the
  // Fix district to repair things, then go back.
  const NAMES = ["Ada", "Sam", "Noor", "Jules", "Mo", "Lea", "Tomás", "Iris", "Kofi", "Mei", "Ravi", "Fenna", "Yusuf", "Lotte", "Ines", "Bram", "Zoë", "Amir"];
  const people = [];
  function newPerson(kind, at) {
    const p = { kind, name: pick(NAMES), x: at.x, y: at.y, tx: at.x, ty: at.y, wait: rnd(0, 3000), speed: kind === "crew" ? rnd(70, 90) : rnd(18, 40), doing: "" };
    p.el = add(dyn, "circle", { cx: p.x, cy: p.y, r: kind === "crew" ? 7 : 5.5, class: kind === "crew" ? "p-crew" : "p-person" });
    people.push(p);
    return p;
  }
  function chooseNext(p) {
    const roll = Math.random();
    if (roll < 0.18) { const s = edgeSpot(); p.tx = s.x; p.ty = s.y; p.doing = "exploring past the edge of the map"; p.exploring = true; p.el.setAttribute("class", "p-explorer"); }
    else if (roll < 0.35) { const d = pick([...DISTRICTS, SQUARE]); p.tx = d.x + rnd(-60, 60); p.ty = d.y + rnd(-50, 50); p.doing = d.name ? `walking to ${d.name}` : "walking to the square"; p.exploring = false; p.el.setAttribute("class", "p-person"); }
    else { const s = knownSpot(); p.tx = s.x; p.ty = s.y; p.doing = "out for a walk"; p.exploring = false; p.el.setAttribute("class", "p-person"); }
  }
  const targetCount = () => clamp(10 + Math.floor(S.patches.length / 6), 10, 26);
  function movePeople(dt) {
    while (people.filter((p) => p.kind === "resident").length < targetCount()) newPerson("resident", knownSpot());
    for (let i = people.length - 1; i >= 0; i--) {
      const p = people[i];
      if (p.wait > 0) { p.wait -= dt; continue; }
      const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), step = (p.speed * dt) / 1000;
      if (d > step) { p.x += (dx / d) * step; p.y += (dy / d) * step; }
      else {
        p.x = p.tx; p.y = p.ty;
        if (p.kind === "crew") { crewArrived(p, i); continue; }
        if (p.kind === "crew-back") { p.after(); continue; }
        if (p.exploring && grow(p, rnd(110, 170))) feed(`${p.name} explored a new street, and the map grew.`, "brand");
        p.wait = rnd(800, 6000);
        chooseNext(p);
      }
      if (still()) { p.el.setAttribute("cx", p.tx.toFixed(1)); p.el.setAttribute("cy", p.ty.toFixed(1)); }
      else { p.el.setAttribute("cx", p.x.toFixed(1)); p.el.setAttribute("cy", p.y.toFixed(1)); }
    }
  }

  /* ===================== 8. Reports ===================== */
  // A report is a record: what, where, who noticed it, and when it reached
  // each step. Its traveller on the loop road shows where it is in the loop;
  // its pin stays where it was noticed.
  const reports = [];
  let nextId = 1, followId = 0;
  const STAGE_NAMES = ["Noticed", "Shared", "Understood", "Planned", "Fixed"];
  const fN = () => DISTRICTS[0].f, span = mod(DISTRICTS[4].f - DISTRICTS[0].f, 1);   // Notice to Fix along the loop
  const passAt = DISTRICTS.map((d) => mod(d.f - fN(), 1) / span);                     // where each district sits on the way
  const stageOf = (r) => (r.fixed ? 4 : passAt.filter((q, i) => i && r.p >= q - 1e-6).length);
  const roadPos = (r) => (still() ? along(DISTRICTS[stageOf(r)].f) : along(fN() + Math.min(1, r.p) * span));

  function record(r) {
    const rep = { id: nextId++, p: 0, speed: rnd(0.75, 1.35), waited: false, waitLeft: 0, fixed: 0, crewOut: false, mine: false, times: [Date.now()], ...r };
    rep.pin = add(dyn, "circle", { cx: rep.x, cy: rep.y, r: rep.mine ? 12 : 10, class: "r-pin" + (rep.mine ? " r-mine" : ""), fill: COLOURS[0] });
    rep.tether = add(dyn, "line", { class: "r-tether", opacity: 0 });
    rep.token = add(dyn, "circle", { r: 8, class: "r-token", fill: COLOURS[0] });
    reports.push(rep);
    S.totals.reported++; S.heat.push([Math.round(mod(rep.x, W)), Math.round(mod(rep.y, H))]); if (S.heat.length > 260) S.heat.shift();
    add(heatG, "circle", { cx: mod(rep.x, W), cy: mod(rep.y, H), r: 46, class: "c-heat" });
    noticedAt.push(performance.now());
    grow({ x: rep.x + rnd(-80, 80), y: rep.y + rnd(-80, 80) }, rnd(90, 140));      // recording maps the area around it
    remember();
    return rep;
  }

  // What gets noticed: someone in the city notices something where they are.
  // Some things link to the map, so fixing them changes it.
  function somebodyNotices() {
    const residents = people.filter((p) => p.kind === "resident" && p.wait <= 0);
    const who = residents.length ? pick(residents) : null;
    const roll = Math.random(), segs = understandBits.segs;
    const open = (f) => reports.some((r) => !r.fixed && f(r));
    let r;
    if (roll < 0.22 && !S.corner.redesigned && !open((x) => x.corner))
      r = { kind: "broken", corner: true, sev: 3, x: CORNER.x + rnd(-12, 12), y: CORNER.y + rnd(-12, 12), text: pick(["Pothole back again at the busy corner", "Crossing light broken again", "Kerb stones loose at the corner again"]) };
    else if (roll < 0.42 && segs.some((s) => s.what && !open((x) => x.seg === s))) {
      const s = pick(segs.filter((q) => q.what && !open((x) => x.seg === q)));
      r = { kind: "unsafe", seg: s, sev: 3, x: s.x, y: s.y, text: { curb: "High curb, no way across with a wheelchair", steps: "Only steps here, no ramp", rough: "Paving too broken to roll or skate" }[s.what] };
    } else if (roll < 0.5 && !S.gapFixed && !open((x) => x.gap))
      r = { kind: "nature", gap: true, sev: 2, x: understandBits.gapAt.x, y: understandBits.gapAt.y, text: "Hedgehogs crossing the road here at night" };
    else {
      const at = who ? { x: who.x + rnd(-20, 20), y: who.y + rnd(-20, 20) } : knownSpot();
      r = { kind: pick(["broken", "broken", "unsafe", "nature"]), sev: pick([1, 2, 2, 3]), ...at };
      r.text = { broken: pick(["Lamp out for weeks", "Bench slats broken", "Bin overflowing every weekend", "Sign knocked over", "Drain blocked with leaves", "Bike rack bent"]),
                 unsafe: pick(["Crossing too dark at night", "Tree root lifting the pavement", "Cars too fast on this street"]),
                 nature: pick(["Birds nesting in the hedge", "Bees all over the verge", "A fox den by the path"]) }[r.kind];
      if (r.kind === "nature") r.sev = 1;
    }
    r.by = who ? who.name : pick(NAMES);
    const rep = record(r);
    if (who) { who.wait = 2500; who.doing = `noticed: ${rep.text.toLowerCase()}`; }
    feed(`${rep.by} noticed: ${rep.text.toLowerCase()}.`, "brand");
    return rep;
  }

  // Move every report along the loop.
  let nextNotice = 2500;
  function moveReports(dt) {
    nextNotice -= dt;
    if (nextNotice <= 0) {
      const busy = reports.filter((r) => !r.fixed).length;
      if (busy < 8) {
        somebodyNotices();
        if (Math.random() < 0.12 && busy < 6) setTimeout(somebodyNotices, rnd(600, 1800));   // sometimes two things at once
      }
      nextNotice = -Math.log(1 - Math.random()) * 6500 + 1200;                              // uneven gaps: sometimes quick, sometimes quiet
    }
    for (const r of reports) {
      if (r.fixed || r.crewOut) continue;
      const before = stageOf(r);
      if (before === 3 && !r.waited) {                // at Plan: the less urgent wait longer
        r.waited = true; r.waitLeft = (4 - r.sev) * rnd(1800, 3400);
        r.planner = pick(NAMES);
        if (r.corner && S.corner.repairs >= 2) { r.redesign = true; feed(`${r.planner} planned it: the busy corner has broken three times. Redesign, not repair.`, "care"); }
        else if (r.sev === 3) feed(`${r.planner} planned it first: ${r.text.toLowerCase()}.`, "care");
      }
      if (r.waitLeft > 0) { r.waitLeft -= dt; continue; }
      r.p = Math.min(1, r.p + (dt / 42000) * r.speed);
      const after = stageOf(r);
      if (after !== before) { r.times[after] = Date.now(); stepReached(r, after); if (after === 2 || after === 1) pulse(after); }
      if (r.p >= 1 && !r.crewOut) {                  // a crew goes out to the spot
        r.crewOut = true;
        const d = DISTRICTS[4], crew = newPerson("crew", { x: d.x + rnd(-30, 30), y: d.y + rnd(-30, 30) });
        crew.tx = r.x; crew.ty = r.y; crew.report = r; crew.doing = `on the way to fix: ${r.text.toLowerCase()}`;
      }
    }
    for (let i = reports.length - 1; i >= 0; i--) {   // fixed reports fade, then go
      const r = reports[i];
      if (r.fixed && performance.now() - r.fixed > 10000) { r.pin.remove(); r.token.remove(); r.tether.remove(); reports.splice(i, 1); }
    }
  }
  function crewArrived(crew, i) {
    const r = crew.report;
    if (r && !r.fixed) {
      r.fixed = performance.now(); r.times[4] = Date.now();
      if (r.seg) { r.seg.what = ""; S.fixedSegs.push(r.seg.i); drawRoutes(); }
      if (r.gap) { S.gapFixed = true; understandBits.gap.setAttribute("class", "x-link"); }
      if (r.corner) {
        if (r.redesign) { S.corner.redesigned = true; redesignCorner(); feed("Redesigned: the corner kept breaking, so it was rebuilt as a raised crossing. No more repairs needed there.", "care"); }
        else S.corner.repairs++;
      }
      if (!r.redesign) feed(`Fixed by a crew: ${r.text.toLowerCase().replace(/ again.*$/, "")}.`, "furniture");
      S.totals.fixed++; S.fixedLog.unshift({ text: r.text, when: Date.now() }); S.fixedLog.length = Math.min(S.fixedLog.length, 30);
      if (r.mine) { S.impact.fixed++; showImpact(); }
      fixedAt.push(performance.now());
      remember();
      if (r.id === followId) updateFollow(r);
    }
    crew.report = null;
    const d = DISTRICTS[4]; crew.tx = d.x + rnd(-40, 40); crew.ty = d.y + rnd(-40, 40); crew.doing = "heading back to the workshop";
    crew.after = () => { crew.el.remove(); people.splice(people.indexOf(crew), 1); };
    crew.kind = "crew-back";
  }
  function renderReports() {
    for (const r of reports) {
      const s = stageOf(r), p = roadPos(r), colour = COLOURS[s];
      const fade = r.fixed ? Math.max(0, 1 - (performance.now() - r.fixed) / 10000) : 1;
      r.pin.setAttribute("fill", r.fixed ? "var(--faint)" : colour); r.pin.setAttribute("opacity", fade.toFixed(2));
      r.token.setAttribute("cx", p.x.toFixed(1)); r.token.setAttribute("cy", p.y.toFixed(1));
      r.token.setAttribute("fill", colour); r.token.setAttribute("opacity", r.fixed || r.crewOut ? 0 : 1);
      const linked = (r.id === followId || r.mine) && !r.fixed && !r.crewOut;
      r.tether.setAttribute("opacity", linked ? 0.9 : 0);
      if (linked) { r.tether.setAttribute("x1", r.x); r.tether.setAttribute("y1", r.y); r.tether.setAttribute("x2", p.x.toFixed(1)); r.tether.setAttribute("y2", p.y.toFixed(1)); }
    }
  }

  /* ===================== 9. Live graphics ===================== */
  const noticedAt = [], fixedAt = [];
  // Notice: how many reports came in per 10 seconds, the last 2.5 minutes.
  function liveNotice(now) {
    const bins = new Array(15).fill(0);
    for (const t of noticedAt) { const b = Math.max(0, Math.floor((now - t) / 10000)); if (b < 15) bins[14 - b]++; }
    const d = DISTRICTS[0], x0 = d.x - 100, base = d.y + 55, max = Math.max(2, ...bins);
    G.spark.setAttribute("d", bins.map((v, i) => (i ? "L" : "M") + (x0 + i * (200 / 14)).toFixed(1) + " " + (base - (v / max) * 60).toFixed(1)).join(""));
    G.sparkText.textContent = `${S.totals.reported} recorded in your city`;
  }
  // Share: a ring spreads out from the server each time a report arrives.
  const pulses = [];
  function pulse(stage) {
    if (stage !== 1 || still()) return;
    pulses.push({ el: add(G.pulses, "circle", { cx: G.hub.x, cy: G.hub.y, r: 18, class: "g-pulse" }), born: performance.now() });
  }
  function liveShare(now) {
    for (let i = pulses.length - 1; i >= 0; i--) {
      const p = pulses[i], k = (now - p.born) / 1400;
      if (k >= 1) { p.el.remove(); pulses.splice(i, 1); continue; }
      p.el.setAttribute("r", (18 + k * 50).toFixed(1)); p.el.setAttribute("opacity", (1 - k).toFixed(2));
    }
    G.shareText.textContent = `${reports.filter((r) => !r.fixed && stageOf(r) >= 1).length} shared and on their way`;
  }
  // Understand: the share of streets that work in a wheelchair, as a ring that fills.
  let ringShown = 0;
  function liveUnderstand() {
    const segs = understandBits.segs, pct = segs.filter((s) => !["curb", "steps"].includes(s.what)).length / segs.length;
    ringShown += (pct - ringShown) * 0.05;
    const { x, y, r } = G.ring, a = ringShown * Math.PI * 2 - 1e-4, large = a > Math.PI ? 1 : 0;
    G.ringArc.setAttribute("d", `M${x} ${y - r} A${r} ${r} 0 ${large} 1 ${(x + Math.sin(a) * r).toFixed(1)} ${(y - Math.cos(a) * r).toFixed(1)}`);
    G.ringText.textContent = Math.round(ringShown * 100) + "%";
  }
  // Plan: the reports waiting at Plan, most urgent on top. Bars slide into place.
  const priority = (r) => r.sev * (r.mine ? 1.1 : 1);
  function livePlan() {
    const queue = reports.filter((r) => !r.fixed && stageOf(r) >= 2 && !r.crewOut).sort((a, b) => priority(b) - priority(a) || b.p - a.p).slice(0, 4);
    G.bars.forEach((b, i) => {
      const r = queue[i];
      b.tw = r ? 40 + (r.sev / 3) * 120 : 0; b.ty = G.planBase.y + i * 24;
      b.w += (b.tw - b.w) * 0.12; b.y += (b.ty - b.y) * 0.12;
      b.el.setAttribute("width", Math.max(0, b.w).toFixed(1)); b.el.setAttribute("y", b.y.toFixed(1));
      b.el.setAttribute("x", G.planBase.x);
      b.el.setAttribute("opacity", r && stageOf(r) === 3 ? 1 : 0.45);
    });
    G.planText.textContent = queue.length ? `${queue.length} on the board, most urgent first` : "Board clear";
  }
  // Fix: one dot per fix on a timeline, the last five minutes, newest on the right.
  function liveFix(now) {
    const { x, y, g } = G.timeline;
    g.innerHTML = "";
    for (const t of fixedAt) { const age = (now - t) / 300000; if (age < 1) add(g, "circle", { cx: (x + 110 - age * 220).toFixed(1), cy: y, r: 6, class: "g-dot" }); }
    G.fixText.textContent = `${S.totals.fixed} fixed in your city`;
  }

  /* ===================== 10. Feed ===================== */
  const feedEl = $(".feed");
  function feed(str, layer) {
    const p = document.createElement("p");
    p.textContent = str;                            // text, never HTML: visitors' words can end up here
    p.dataset.layer = layer;
    feedEl.append(p);
    while (feedEl.children.length > 3) feedEl.firstChild.remove();
    [...feedEl.children].forEach((c, i, all) => c.classList.toggle("old", i < all.length - 1));
  }

  /* ===================== 11. Camera ===================== */
  const map = $(".map");
  let vw = innerWidth, vh = innerHeight;
  const fitZoom = () => (vw <= 704 ? clamp(vh / 2100, 0.28, 1) : clamp(Math.min(vw / 2100, vh / 1500), 0.28, 1));
  // Start with the loop in the free space: right of the hello card on a desktop, below it on a phone.
  const startView = (z) => (vw <= 704 ? { x: C.x, y: C.y - 170 / z, z } : { x: C.x - 190 / z, y: C.y - 20 / z, z });
  const cam = startView(fitZoom() * 0.92);
  let flight = null;
  function place() {
    const z = cam.z;
    tiles.setAttribute("transform", `translate(${vw / 2 - cam.x * z} ${vh / 2 - cam.y * z}) scale(${z})`);
    const bx = Math.floor(cam.x / W) * W, by = Math.floor(cam.y / H) * H;
    for (const c of copies) { c.el.setAttribute("x", bx + c.dx * W); c.el.setAttribute("y", by + c.dy * H); }
  }
  const toCity = (px, py) => ({ x: (px - vw / 2) / cam.z + cam.x, y: (py - vh / 2) / cam.z + cam.y });
  const inTile = (p) => ({ x: mod(p.x, W), y: mod(p.y, H) });
  function flyTo(x, y, z) {
    const dx = mod(x - cam.x + W / 2, W) - W / 2, dy = mod(y - cam.y + H / 2, H) - H / 2;
    const to = { x: cam.x + dx, y: cam.y + dy, z: z ?? cam.z };
    if (still()) { Object.assign(cam, to); flight = null; return; }
    flight = { from: { ...cam }, to, start: performance.now(), ms: 900 };
  }
  const besideCard = (x, y, z) => (vw <= 704 ? { x, y: y + (vh * 0.22) / z } : { x: x + 220 / z, y });

  /* ===================== 12. Cards ===================== */
  const card = $(".card");
  let openId = null;
  for (const p of PLACES) {
    const art = document.getElementById(p.id), b = document.createElement("button");
    b.type = "button"; b.textContent = art.dataset.title; b.dataset.place = p.id; b.dataset.layer = art.dataset.layer;
    b.addEventListener("click", () => openPlace(p.id, true));
    $(".places").append(b);
  }
  function showArticle(id) {
    openId = id;
    card.hidden = false;
    $$(".place").forEach((a) => (a.hidden = a.id !== id));
    card.dataset.layer = document.getElementById(id).dataset.layer;
    $$(".places button").forEach((b) => b.setAttribute("aria-current", String(b.dataset.place === id)));
    plotsG.classList.toggle("show-plans", id === "planned");      // light up the roadmap plots
    card.scrollTop = 0;
    refreshCard();
  }
  function openPlace(id, fly) {
    if (followId) stopFollow();
    showArticle(id);
    if (!fly) return;
    if (id === "planned") { const z = fitZoom() * 0.92; flyTo(C.x + 200 / z, C.y, z); return; }
    const p = PLACES.find((q) => q.id === id), z = Math.max(cam.z, fitZoom() * 1.8), t = besideCard(p.x, p.y, z);
    flyTo(t.x, t.y, z);
  }
  function closeCard() {
    card.hidden = true; openId = null; plotsG.classList.remove("show-plans");
    $$(".places button").forEach((b) => b.setAttribute("aria-current", "false"));
    if (followId) stopFollow();
  }
  card.querySelector(".close").addEventListener("click", closeCard);

  // Lists in cards. Text always goes in with textContent.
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

  // Refresh whatever the open card shows (called every second).
  function refreshCard() {
    if (openId === "notice") drawStream();
    if (openId === "plan") {
      const box = $('[data-out="queue"]'); box.innerHTML = "";
      const queue = reports.filter((r) => !r.fixed && stageOf(r) >= 2 && !r.crewOut).sort((a, b) => priority(b) - priority(a));
      box.append(queue.length ? list(queue, (r) => (stageOf(r) === 3 ? "On the board" : "Arriving"), (r) => (r.sev / 3) * 100) : empty("Nothing waiting right now."));
    }
    if (openId === "fix") {
      const box = $('[data-out="fixed"]'); box.innerHTML = "";
      box.append(S.fixedLog.length ? list(S.fixedLog.slice(0, 8), (f) => ago(f.when)) : empty("Nothing fixed yet. Give it a minute."));
    }
    if (openId === "planned") listRoadmap();
  }
  setInterval(refreshCard, 1000);

  // Notice card: a stream chart. How many reports are at each step, sampled
  // every few seconds, stacked, so you see the loop's flow change over time.
  const samples = [];
  setInterval(() => {
    const counts = [0, 0, 0, 0, 0];
    for (const r of reports) counts[r.fixed || r.crewOut ? 4 : stageOf(r)]++;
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
      add(s, "path", { d, style: `fill: ${COLOURS[k]}`, opacity: 0.85, stroke: "var(--ground)", "stroke-width": 1.5 });
      lower = upper;
    }
    ["Noticed", "Shared", "Understood", "Planned", "Fixing"].forEach((t, k) => {
      const lx = [14, 80, 140, 222, 292][k];          // legend spacing follows the word lengths
      add(s, "circle", { cx: lx, cy: 124, r: 4, style: `fill: ${COLOURS[k]}` });
      label(s, lx + 8, 128, t, "ch-text", "start");
    });
  }

  // Understand card: the try-it. The buttons recolour the district's streets.
  const BAD = { walk: [], wheel: ["curb", "steps"], skate: ["rough", "steps"] };
  const MODES = [["walk", "Walking"], ["wheel", "Wheelchair"], ["skate", "Skateboard"]];
  let mode = "walk";
  const works = (m) => understandBits.segs.filter((s) => !BAD[m].includes(s.what)).length;
  function drawRoutes() {
    for (const s of understandBits.segs) s.el.setAttribute("class", "x-seg" + (BAD[mode].includes(s.what) ? " bad" : ""));
    const box = $('[data-chart="routes"]'); box.innerHTML = "";
    const s = add(box, "svg", { viewBox: "0 0 360 100", role: "img", "aria-label": "Bar chart: share of this district's streets that work for walking, wheelchair and skateboard" });
    MODES.forEach(([m, name], i) => {
      const n = understandBits.segs.length, pct = Math.round((works(m) / n) * 100), y = 4 + i * 32;
      label(s, 0, y + 15, name, m === mode ? "ch-strong" : "ch-text", "start");
      add(s, "rect", { x: 92, y, width: 220, height: 20, rx: 4, class: "ch-track" });
      add(s, "rect", { x: 92, y, width: Math.max(4, (pct / 100) * 220), height: 20, rx: 4, class: "ch-bar", opacity: m === mode ? 1 : 0.45 });
      label(s, 360, y + 15, pct + "%", m === mode ? "ch-strong" : "ch-text", "end");
    });
    const blocked = understandBits.segs.length - works(mode);
    $('[data-out="routes"]').textContent = blocked
      ? `${blocked} of ${understandBits.segs.length} streets here don't work ${mode === "wheel" ? "in a wheelchair" : "on a skateboard"}. They show in red. When a report about one gets fixed, it turns back for good.`
      : mode === "walk" ? "Every street here works on foot. Try the other two." : "Every street here works now. The fixes did that.";
  }
  $$("[data-mode]").forEach((b) => b.addEventListener("click", () => {
    mode = b.dataset.mode;
    $$("[data-mode]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
    drawRoutes();
  }));

  // What's planned card: the roadmap as a list, from the same data as the plots.
  function listRoadmap() {
    const box = $(".roadmap-list");
    if (box.childElementCount) return;              // static: draw once
    for (const [id, road] of Object.entries(ROADMAP)) {
      const layer = DISTRICTS.find((d) => d.id === id)?.layer || "brand";
      const h = document.createElement("p"); h.className = "road-tool"; h.textContent = road.tool;
      const ul = document.createElement("ul"); ul.className = "road-items"; ul.dataset.layer = layer;
      for (const [, long, status] of road.items) { const li = document.createElement("li"); li.className = status; li.textContent = long; ul.append(li); }
      box.append(h, ul);
    }
  }

  // Following a report around the loop
  const STEP_TEXT = [
    (r) => `<b>Noticed</b> by ${r.by || "you"}.`,
    () => "<b>Shared</b> with the neighbourhood, on their own server.",
    () => "<b>Understood:</b> checked against routes and nature data.",
    (r) => `<b>Planned</b>${r.planner ? ` by ${r.planner}` : ""}: the most urgent go first.`,
    () => "<b>Fixed</b> by a crew from the workshop.",
  ];
  function startFollow() {
    let r = reports.filter((x) => !x.fixed && x.p < 0.25).sort((a, b) => a.p - b.p)[0];
    if (!r) r = somebodyNotices();
    followId = r.id;
    $(".follow-title").textContent = r.text;
    showArticle("following"); updateFollow(r);
    const z = fitZoom() * 1.7, t = besideCard(r.x, r.y, z);
    flyTo(t.x, t.y, z);
  }
  function updateFollow(r) {
    const ol = $(".follow-steps"), s = stageOf(r);
    // the step texts contain only our own words plus names from our list, never visitor text
    ol.innerHTML = STEP_TEXT.map((f, i) => `<li class="${i <= s ? "done" : ""}"><span>${f(r)}</span></li>`).join("");
  }
  function stepReached(r, s) {
    if (r.id === followId) updateFollow(r);
    if (r.mine && s < 4) feed(`Your report: ${STAGE_NAMES[s].toLowerCase()}.`, DISTRICTS[s].layer);
  }
  function stopFollow() { followId = 0; if (openId === "following") { card.hidden = true; openId = null; } }
  $(".follow").addEventListener("click", startFollow);
  $(".stop-follow").addEventListener("click", stopFollow);

  /* ===================== 13. Visitors ===================== */
  function showImpact() {
    const el = $(".impact");
    el.hidden = !S.impact.added;
    el.innerHTML = `Your impact: <b>${S.impact.added}</b> reported, <b>${S.impact.fixed}</b> fixed`;
  }
  function showStats() {
    $(".stats-text").textContent = `Your city: ${S.totals.reported} records, ${S.totals.fixed} fixes, visit ${S.visits}.`;
  }
  setInterval(showStats, 2000);
  $(".fresh").addEventListener("click", () => {
    if (!confirmFresh()) return;
    try { localStorage.removeItem(KEY); } catch { /* fine */ }
    location.reload();
  });
  // A two-click confirm on the button itself, because browser pop-ups are blocked in some viewers.
  let armed = 0;
  function confirmFresh() {
    const b = $(".fresh");
    if (performance.now() - armed < 4000) return true;
    armed = performance.now(); b.textContent = "Click again to reset your city";
    setTimeout(() => (b.textContent = "Start fresh"), 4000);
    return false;
  }

  const form = $(".report-form");
  let draftAt = null, draftKind = "unsafe";
  $$("[data-kind]").forEach((b) => b.addEventListener("click", () => {
    draftKind = b.dataset.kind;
    $$("[data-kind]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
  }));
  function openForm(px, py, at) {
    draftAt = at; form.hidden = false;
    form.style.transform = `translate(${clamp(px + 14, 8, vw - form.offsetWidth - 8)}px, ${clamp(py - form.offsetHeight / 2, 8, vh - form.offsetHeight - 60)}px)`;
    $("#report-text").value = ""; $("#report-text").focus();
  }
  const closeForm = () => { form.hidden = true; draftAt = null; };
  form.querySelector(".cancel").addEventListener("click", closeForm);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!draftAt) return;
    const words = $("#report-text").value.trim() || { unsafe: "Something unsafe here", broken: "Something broken here", nature: "Wildlife seen here" }[draftKind];
    const r = record({ kind: draftKind, sev: draftKind === "unsafe" ? 3 : draftKind === "broken" ? 2 : 1, x: draftAt.x, y: draftAt.y, text: words, mine: true, by: "you" });
    S.impact.added++; showImpact(); remember();
    feed("Your report: noticed. Watch it travel the loop road.", "brand");
    closeForm();
    followId = r.id; $(".follow-title").textContent = r.text; showArticle("following"); updateFollow(r);
  });

  $(".idea-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = $("#idea-text").value.trim();
    if (!v) return;
    S.ideas.push(v.slice(0, 60)); remember();
    $("#idea-text").value = "";
    drawPlots(); plotsG.classList.add("show-plans"); listIdeas();
    feed("Your idea is a dotted plot by the square now.", "brand");
  });
  function listIdeas() {
    const box = $(".ideas-out"); box.innerHTML = "";
    if (!S.ideas.length) return;
    const ul = document.createElement("ul"); ul.className = "small";
    for (const i of S.ideas) { const li = document.createElement("li"); li.textContent = i; ul.append(li); }
    const a = document.createElement("a"); a.className = "btn"; a.textContent = "Email your ideas to us";
    a.href = `mailto:${CONTACT}?subject=${encodeURIComponent("Ideas for Open Source Outside")}&body=${encodeURIComponent(S.ideas.map((i) => "- " + i).join("\n"))}`;
    const note = document.createElement("p"); note.className = "small"; note.textContent = "Your ideas stay in your browser until you send them.";
    box.append(ul, a, note);
  }

  /* ===================== 14. Input ===================== */
  const pointers = new Map();
  let down = null, dragged = false, pinch = 0;
  function zoomAt(px, py, f) {
    const before = toCity(px, py);
    cam.z = clamp(cam.z * f, 0.22, 2.6);
    const after = toCity(px, py);
    cam.x += before.x - after.x; cam.y += before.y - after.y; flight = null;
  }
  function whatIsAt(px, py) {
    const p = inTile(toCity(px, py)), reach = 16 / cam.z;
    const r = reports.find((x) => !x.fixed && Math.hypot(x.x - p.x, x.y - p.y) < reach);
    if (r) return { report: r };
    const who = people.find((q) => Math.hypot(q.x - p.x, q.y - p.y) < 12 / cam.z);
    if (who) return { person: who };
    const b = plotBoxes.find((q) => p.x > q.x && p.x < q.x + q.w && p.y > q.y && p.y < q.y + q.h);
    if (b) return { plot: b, place: "planned" };
    const pl = PLACES.find((q) => q.hit(p));
    return { place: pl?.id, at: p };
  }
  const personSays = (q) => (q.kind === "resident" ? `${q.name}, ${q.doing || "out for a walk"}` : `A crew, ${q.doing}`);
  map.addEventListener("pointerdown", (e) => {
    map.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { down = { x: e.clientX, y: e.clientY }; dragged = false; }
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  map.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) {
      const hit = whatIsAt(e.clientX, e.clientY);
      if (hit.report) showTip(`${hit.report.text}. ${STAGE_NAMES[stageOf(hit.report)]}. Noticed by ${hit.report.by}.`, e.clientX, e.clientY);
      else if (hit.person) showTip(personSays(hit.person), e.clientX, e.clientY);
      else if (hit.plot) showTip(hit.plot.say, e.clientX, e.clientY);
      else hideTip();
      map.style.cursor = hit.report || hit.place || hit.person ? "pointer" : "";
      return;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch); pinch = d; dragged = true; return;
    }
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { dragged = true; map.classList.add("dragging"); }
    if (dragged) { cam.x -= (e.clientX - prev.x) / cam.z; cam.y -= (e.clientY - prev.y) / cam.z; flight = null; if (followId) stopFollow(); }
  });
  map.addEventListener("pointerup", (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = 0;
    map.classList.remove("dragging");
    if (pointers.size || dragged || !down) return;
    closeForm();
    const hit = whatIsAt(e.clientX, e.clientY);
    if (hit.report) { showTip(`${hit.report.text}. ${STAGE_NAMES[stageOf(hit.report)]}.`, e.clientX, e.clientY, 2500); openPlace(DISTRICTS[stageOf(hit.report)].id, false); }
    else if (hit.person) showTip(personSays(hit.person), e.clientX, e.clientY, 2500);
    else if (hit.place) openPlace(hit.place, hit.place !== "planned");
    else openForm(e.clientX, e.clientY, hit.at);
    down = null;
  });
  map.addEventListener("pointercancel", (e) => { pointers.delete(e.pointerId); pinch = 0; map.classList.remove("dragging"); });
  map.addEventListener("wheel", (e) => { e.preventDefault(); closeForm(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  map.addEventListener("keydown", (e) => {
    const s = 70 / cam.z, moves = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] };
    if (moves[e.key]) { e.preventDefault(); cam.x += moves[e.key][0]; cam.y += moves[e.key][1]; flight = null; }
    if (e.key === "+" || e.key === "=") zoomAt(vw / 2, vh / 2, 1.25);
    if (e.key === "-") zoomAt(vw / 2, vh / 2, 0.8);
    if (e.key === "Enter") { const hit = whatIsAt(vw / 2, vh / 2); if (hit.place) openPlace(hit.place, true); else openForm(vw / 2, vh / 2, hit.at); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!form.hidden) closeForm(); else closeCard(); } });
  addEventListener("resize", () => { vw = innerWidth; vh = innerHeight; });

  /* ===================== 15. Running ===================== */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(100, now - last); last = now;
    if (!document.hidden) {
      movePeople(dt);
      moveReports(dt);
    }
    renderReports();
    liveNotice(now); liveShare(now); liveUnderstand(); livePlan(); liveFix(now);
    if (followId) {
      const r = reports.find((x) => x.id === followId);
      if (!r) stopFollow();
      else if (!flight) {
        const crew = people.find((q) => q.report === r);
        const p = r.fixed ? { x: r.x, y: r.y } : crew ? { x: crew.x, y: crew.y } : roadPos(r), t = besideCard(p.x, p.y, cam.z);
        const dx = mod(t.x - cam.x + W / 2, W) - W / 2, dy = mod(t.y - cam.y + H / 2, H) - H / 2, k = still() ? 1 : 0.05;
        cam.x += dx * k; cam.y += dy * k;
        if (r.fixed && performance.now() - r.fixed > 4000) { feed("That's the loop. Click anywhere to add your own report.", "brand"); stopFollow(); }
      }
    }
    if (flight) {
      const t = Math.min(1, (now - flight.start) / flight.ms), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      for (const k of ["x", "y", "z"]) cam[k] = flight.from[k] + (flight.to[k] - flight.from[k]) * e;
      if (t >= 1) flight = null;
    }
    place();
    requestAnimationFrame(frame);
  }

  // Start-up: the remembered city, its people, and a few reports already on their way.
  drawKnown(); drawPlots();
  for (const [x, y] of S.heat) add(heatG, "circle", { cx: x, cy: y, r: 46, class: "c-heat" });
  for (let i = 0; i < targetCount(); i++) { const p = newPerson("resident", knownSpot()); chooseNext(p); }
  for (const p of [0.15, 0.45, 0.7]) { const r = somebodyNotices(); r.p = p; }
  drawRoutes(); showImpact(); showStats(); listIdeas();
  if (S.corner.redesigned) corner.text.textContent = "Redesigned: a raised crossing";
  feed(S.visits > 1 ? `Welcome back. Your city has ${S.totals.reported} records so far.` : "The city is running. People notice things, and the loop gets them fixed.", "brand");
  place();
  requestAnimationFrame(frame);
}
