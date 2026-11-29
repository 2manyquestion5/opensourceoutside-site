/*
  Open Source Outside: version 4, "The city and its region". See PLAN.md.

  The idea in one breath: one main city, made of quarters that touch, holds
  everything: the town hall, the main square, the café, hubs and open
  designs. Around it are a few towns and villages, then countryside that
  fades into fog. The loop (Notice, Share, Understand, Plan, Fix) runs in
  every area. Fixes make places and connections better; wear slowly makes
  them worse. The map clears slowly: one new place per visit, or when you
  send someone to explore. Nothing has a hard edge, but the camera drifts
  gently back to the city if you wander off.

  Parts, in order:
   1. Helpers        small tools used everywhere
   2. The region     the city, its quarters, towns, villages, connections
   3. Detail         streets and things inside an area
   4. Memory         what this browser remembers between visits
   5. Theme          the round light/dark button
   6. Drawing        putting it all on screen, and the fog
   7. People         residents, explorers and crews, and the traces they leave
   8. Reports        records that go round the loop and get fixed
   9. Feed           the live lines at the bottom left
  10. Camera         moving, zooming, levels, the drift home
  11. Key            the map legend, per zoom level
  12. Cards          areas, how it works, designs, support, roadmap, following
  13. Visitors       your reports, ideas, start fresh
  14. Input          mouse, touch, keyboard
  15. Running        the animation loop and start-up

  Built into the browser: document, createElementNS, setAttribute,
  requestAnimationFrame, addEventListener, localStorage, matchMedia, Math, Map.
  Every other name is ours. All of it sits inside { } so our names can't
  clash with anything else.
*/
{
  /* ===================== 1. Helpers ===================== */
  const CONTACT = "hello@opensourceoutside.org";     // also in index.html: replace both
  const DONATE = "YOUR-DONATION-LINK";                    // a Ko-fi, Liberapay or Open Collective page; until then, the buttons send an email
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
  // A wobbly closed outline round (cx, cy).
  function blob(cx, cy, r, wobble, seed) {
    const n = 14, pts = [];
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
  const lcFirst = (s) => s[0].toLowerCase() + s.slice(1);   // "Lamp out" becomes "lamp out", but names keep their capitals
  const line = (s) => `M${s[0].toFixed(1)} ${s[1].toFixed(1)}L${s[2].toFixed(1)} ${s[3].toFixed(1)}`;
  const poly = (pts) => "M" + pts.map((p) => p.x.toFixed(1) + " " + p.y.toFixed(1)).join("L");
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

  /* ===================== 2. The region ===================== */
  // Everything comes from one seed, so the region is the same on every visit.
  // Places: the city, towns and villages. Areas: what has a condition and its
  // own loop. A town or village is one area; the city has several quarters.
  const TYPES = {
    centre: { name: "Old centre", suffix: ["Market", "Old Town", "Cross"], lead: "Narrow, irregular streets round the main square. The most people, so the most wear." },
    river: { name: "River quarter", suffix: ["Quay", "Bridge", "Banks"], lead: "Streets that stop at the water, and a few bridges that everything depends on." },
    garden: { name: "Garden suburb", suffix: ["Gardens", "Green", "Lanes"], lead: "Curving lanes and big gardens. Quiet and green, but every trip is the long way round." },
    park: { name: "Park edge", suffix: ["Common", "Fields", "Wood"], lead: "Half park, half houses. The park is the reason people live here." },
    works: { name: "Workshop strip", suffix: ["Works", "Yards", "Wharf"], lead: "Long straight streets and big yards. Built for trucks, not for people." },
    grid: { name: "New district", suffix: ["Rise", "Heights", "Row"], lead: "A tidy grid, built all at once. So everything wears out at the same time too." },
    village: { name: "Village", suffix: ["End", "Hollow", "Wick", "Ford"], lead: "A handful of streets and one road out. When that road is bad, everything is far away." },
  };
  const PREFIX = ["Elm", "Mill", "Brook", "Linden", "Heath", "Ash", "Willow", "Stone", "Haven", "Beacon", "Orchard", "Fen", "Copper", "Lark", "Clay", "Rook", "Sorrel", "Alder", "Hazel", "Kestrel", "Thorn", "Cedar"];
  const RG = mulberry32(4242);
  let nameStep = 0;
  // Names step through the list by 5 (and 22 isn't divisible by 5), so no two areas share a first word.
  const nameFor = (type) => PREFIX[(nameStep++ * 5) % PREFIX.length] + " " + type.suffix[Math.floor(RG() * type.suffix.length)];

  const CITY = { key: "city", kind: "city", x: 0, y: 0, r: 1150, name: "The city", seed: 11 };
  const quarters = [];
  {
    const kinds = ["river", "garden", "park", "works", "grid", "garden", "grid"];
    for (let k = kinds.length - 1; k > 0; k--) { const m = Math.floor(RG() * (k + 1)); [kinds[k], kinds[m]] = [kinds[m], kinds[k]]; }
    const addQuarter = (x, y, t) => quarters.push({ key: "q" + quarters.length, kind: "quarter", place: CITY, x, y, r: 430, type: TYPES[t], typeId: t, seed: 1000 + quarters.length * 7919, base: 0.35 + RG() * 0.35 });
    addQuarter(0, 0, "centre");
    const a0 = RG() * Math.PI * 2;
    kinds.forEach((t, k) => { const a = a0 + (k * Math.PI * 2) / 7 + (RG() - 0.5) * 0.5, d = 580 + RG() * 170; addQuarter(Math.cos(a) * d, Math.sin(a) * d, t); });
    for (const q of quarters) q.name = nameFor(q.type);
  }
  CITY.areas = quarters;
  const nearestQuarter = (p) => quarters.reduce((b, q) => (dist(p, q) < dist(p, b) ? q : b));
  const inCity = (p) => dist(p, CITY) < CITY.r * (1 + 0.05 * Math.sin(Math.atan2(p.y, p.x) * 5));

  // Towns and villages: placed at uneven distances, never on top of each other.
  const places = [CITY], others = [];
  function placeAround(n, d0, d1, r0, r1, kind, typeIds) {
    const a0 = RG() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      for (let tries = 0; tries < 30; tries++) {
        const a = a0 + (k * Math.PI * 2) / n + (RG() - 0.5) * 0.9, d = d0 + RG() * (d1 - d0), r = r0 + RG() * (r1 - r0);
        const p = { x: Math.cos(a) * d, y: Math.sin(a) * d, r };
        if (places.some((q) => dist(p, q) < p.r + q.r + 320)) continue;
        const t = typeIds[Math.floor(RG() * typeIds.length)];
        const pl = { ...p, key: kind[0] + others.length, kind, type: TYPES[t], typeId: t, seed: 5000 + others.length * 104729, base: 0.3 + RG() * 0.45 };
        pl.name = nameFor(pl.type); pl.place = pl; pl.areas = [pl];
        places.push(pl); others.push(pl);
        break;
      }
    }
  }
  placeAround(4, 2050, 2700, 300, 380, "town", ["river", "garden", "park", "works", "grid"]);
  placeAround(6, 3300, 4500, 140, 190, "village", ["village"]);
  const areas = [...quarters, ...others];
  const byKey = new Map([...areas, CITY].map((a) => [a.key, a]));
  const areaAt = (p) => (inCity(p) ? nearestQuarter(p) : others.find((o) => dist(p, o) < o.r) || null);

  // Connections between places: the city to every town, towns to their
  // neighbours, every village to whatever is nearest.
  const KINDS = { road: { word: "road", layer: "routes" }, path: { word: "footpath", layer: "routes" }, green: { word: "green corridor", layer: "nature" } };
  const links = [];
  function connect(a, b, kinds) {
    if (links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) return;
    const kind = kinds[Math.floor(RG() * kinds.length)];
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), ux = dx / d, uy = dy / d;
    const p0 = { x: a.x + ux * a.r * 0.96, y: a.y + uy * a.r * 0.96 }, p2 = { x: b.x - ux * b.r * 0.92, y: b.y - uy * b.r * 0.92 };
    const bend = (RG() - 0.5) * d * 0.25, p1 = { x: (p0.x + p2.x) / 2 - uy * bend, y: (p0.y + p2.y) / 2 + ux * bend };
    const at = (t) => ({ x: (1 - t) ** 2 * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x, y: (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y });
    links.push({ key: a.key + ">" + b.key, a, b, kind, base: 0.25 + RG() * 0.55, at, d: `M${p0.x.toFixed(1)} ${p0.y.toFixed(1)}Q${p1.x.toFixed(1)} ${p1.y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}` });
  }
  const towns = others.filter((o) => o.kind === "town"), villages = others.filter((o) => o.kind === "village");
  towns.forEach((t) => connect(CITY, t, ["road", "road", "green"]));
  towns.forEach((t, k) => connect(t, towns[(k + 1) % towns.length], ["path", "green", "road"]));
  for (const v of villages) {
    const near = [CITY, ...towns].sort((p, q) => dist(v, p) - p.r - (dist(v, q) - q.r))[0];
    connect(near, v, ["road", "path", "green"]);
  }
  const other = (l, p) => (l.a === p ? l.b : l.a);
  const nm = (p) => (p === CITY ? "the city" : p.name);           // "the city" reads better mid-sentence
  const linksOf = (p) => links.filter((l) => l.a === p || l.b === p);

  // The river: one long wavy line across the region, through the river quarter.
  const RIVER = [];
  {
    const q = quarters.find((x) => x.typeId === "river"), a = Math.atan2(q.y, q.x) + Math.PI / 2, ux = Math.cos(a), uy = Math.sin(a);
    for (let t = -7000; t <= 7000; t += 120) { const w = 170 * Math.sin(t / 850); RIVER.push({ x: q.x + ux * t - uy * w, y: q.y + uy * t + ux * w }); }
  }
  const riverDist = (p) => { let m = Infinity; for (let k = 1; k < RIVER.length; k++) { const a = RIVER[k - 1], b = RIVER[k], dx = b.x - a.x, dy = b.y - a.y, t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1); m = Math.min(m, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)); } return m; };

  // Fixed things in the city centre.
  const SQUARE = { x: 0, y: 0, r: 115 }, HALL = { x: 0, y: -225 }, CAFE = { x: 150, y: 70 };
  // The city's own roads: one out to every connection, and a ring.
  const ringAt = (a) => { const r = CITY.r * 0.55 * (1 + 0.06 * Math.sin(a * 3 + 1)); return { x: Math.cos(a) * r, y: Math.sin(a) * r }; };
  const CITY_ROADS = linksOf(CITY).map((l) => { const o = other(l, CITY), d = dist(o, CITY); return [(o.x / d) * 140, (o.y / d) * 140, (o.x / d) * CITY.r * 0.97, (o.y / d) * CITY.r * 0.97]; });
  const RING = Array.from({ length: 61 }, (_, k) => ringAt((k / 60) * Math.PI * 2));

  // Voronoi cells for the quarters: each is the area closer to its seed than
  // to any other. Cut a big square down by the line halfway to each other seed.
  function cellOf(q) {
    let pts = [{ x: -1500, y: -1500 }, { x: 1500, y: -1500 }, { x: 1500, y: 1500 }, { x: -1500, y: 1500 }];
    for (const o of quarters) {
      if (o === q) continue;
      const nx = o.x - q.x, ny = o.y - q.y, mx = (o.x + q.x) / 2, my = (o.y + q.y) / 2;
      const side = (p) => (p.x - mx) * nx + (p.y - my) * ny;        // below 0: closer to q
      const out = [];
      pts.forEach((p, k) => {
        const n = pts[(k + 1) % pts.length], sp = side(p), sn = side(n);
        if (sp <= 0) out.push(p);
        if (sp * sn < 0) { const t = sp / (sp - sn); out.push({ x: p.x + (n.x - p.x) * t, y: p.y + (n.y - p.y) * t }); }
      });
      pts = out;
    }
    return pts;
  }

  /* ===================== 3. Detail ===================== */
  // The streets and things of one area, worked out from its seed when first
  // needed, then kept.
  const detailCache = new Map();
  function detail(a) {
    if (detailCache.has(a.key)) return detailCache.get(a.key);
    const R = mulberry32(a.seed), segs = [], skips = [], q = a.kind === "quarter";
    const member = q ? (p) => nearestQuarter(p) === a && inCity({ x: p.x * 1.04, y: p.y * 1.04 }) : (p) => dist(p, a) < a.r * 0.86;
    const half = q ? 650 : a.r;
    skips.push((p) => riverDist(p) < 50 && R() > 0.12);             // a few streets cross the river: bridges
    if (q) skips.push((p) => dist(p, SQUARE) < SQUARE.r + 15 || dist(p, HALL) < 95 || dist(p, CAFE) < 40);
    const ok = (p) => member(p) && !skips.some((s) => s(p));
    // A street grid: blocks of stepA by stepB, turned by `angle`.
    function grid(stepA, stepB, angle, drop, jitter) {
      const cos = Math.cos(angle), sin = Math.sin(angle), W = (u, v) => ({ x: a.x + u * cos - v * sin, y: a.y + u * sin + v * cos });
      const lines = (step, len, flip) => {
        for (let v = -half; v <= half; v += step) {
          const vv = v + (R() - 0.5) * jitter * step;
          for (let u = -half; u < half; u += len) {
            const p = flip ? W(vv, u) : W(u, vv), e = flip ? W(vv, u + len) : W(u + len, vv), m = { x: (p.x + e.x) / 2, y: (p.y + e.y) / 2 };
            if (R() > drop && ok(m)) segs.push([p.x, p.y, e.x, e.y]);
          }
        }
      };
      lines(stepB, stepA, false); lines(stepA, stepB, true);
    }
    const dir = R() * Math.PI * 2, out = { segs, parks: [], trees: [], benches: [], square: null };
    const size = q ? 430 : a.r, t = a.typeId;
    if (t === "centre") { out.square = SQUARE; grid(48, 56, 0.35, 0.1, 0.55); }
    if (t === "river") grid(62, 62, dir, 0.1, 0.25);
    if (t === "garden") {
      for (const f of [0.25, 0.5, 0.75]) {
        const n = 24, pts = [];
        for (let k = 0; k <= n; k++) { const an = (k / n) * Math.PI * 2, w = 1 + 0.08 * Math.sin(k * 1.7 + f * 9); pts.push({ x: a.x + Math.cos(an) * size * f * w, y: a.y + Math.sin(an) * size * f * w }); }
        for (let k = 0; k < n; k++) { const m = { x: (pts[k].x + pts[k + 1].x) / 2, y: (pts[k].y + pts[k + 1].y) / 2 }; if (R() > 0.12 && ok(m)) segs.push([pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y]); }
      }
      for (let s = 0; s < 6; s++) {
        const an = dir + s * 1.05 + (R() - 0.5) * 0.4;
        for (let k = 0; k < 4; k++) { const f0 = 0.1 + k * 0.2, s0 = [a.x + Math.cos(an) * size * f0, a.y + Math.sin(an) * size * f0, a.x + Math.cos(an + 0.05) * size * (f0 + 0.2), a.y + Math.sin(an + 0.05) * size * (f0 + 0.2)];
          if (ok({ x: (s0[0] + s0[2]) / 2, y: (s0[1] + s0[3]) / 2 })) segs.push(s0); }
      }
    }
    if (t === "park") {
      const pk = { x: a.x + Math.cos(dir) * size * 0.3, y: a.y + Math.sin(dir) * size * 0.3, r: size * 0.5 };
      out.parks.push(pk); skips.push((p) => dist(p, pk) < pk.r * 1.05);
      grid(60, 64, R() * Math.PI, 0.15, 0.35);
    }
    if (t === "works") grid(200, 95, R() * Math.PI, 0.1, 0.1);
    if (t === "grid") grid(70, 70, Math.round(R() * 6) * (Math.PI / 12), 0.04, 0);
    if (t === "village") grid(72, 72, R() * Math.PI, 0.45, 0.3);
    if (t !== "park" && t !== "works" && t !== "village") for (let k = 0; k < 1 + Math.floor(R() * 2); k++) {
      const an = R() * Math.PI * 2, d = R() * size * 0.55;
      out.parks.push({ x: a.x + Math.cos(an) * d, y: a.y + Math.sin(an) * d, r: 35 + R() * 35 });
    }
    // Main streets: towns and villages get one out towards each connection.
    out.mains = q ? [] : linksOf(a).map((l) => { const o = other(l, a), d = dist(o, a); return [a.x, a.y, a.x + ((o.x - a.x) / d) * a.r * 0.95, a.y + ((o.y - a.y) / d) * a.r * 0.95]; });
    // The busy crossing: on a main road, where traffic meets people.
    if (t === "centre") { const r0 = CITY_ROADS[0], d0 = Math.hypot(r0[2], r0[3]); out.busy = { x: (r0[2] / d0) * 270, y: (r0[3] / d0) * 270 }; }
    else if (q) out.busy = ringAt(Math.atan2(a.y, a.x));
    else { const m0 = out.mains[0]; out.busy = { x: a.x + (m0[2] - a.x) * 0.55, y: a.y + (m0[3] - a.y) * 0.55 }; }
    const ha = dir + Math.PI * 0.75;
    out.hub = t === "centre" ? { x: -190, y: 150 } : { x: a.x + Math.cos(ha) * size * 0.3, y: a.y + Math.sin(ha) * size * 0.3 };
    if (!out.square && (t === "grid" || t === "garden") && R() < 0.6) out.square = { x: a.x - Math.cos(ha) * size * 0.3, y: a.y - Math.sin(ha) * size * 0.3, r: 60 };
    // Problem streets: sections that don't work for everyone.
    const what = ["curb", "steps", "rough", "curb", "steps", "rough"];
    out.problems = [];
    for (let k = 0; k < (t === "village" ? 2 : 4 + Math.floor(R() * 3)) && segs.length; k++) {
      const idx = Math.floor(R() * segs.length), s = segs[idx];
      if (out.problems.some((x) => x.idx === idx)) continue;
      out.problems.push({ idx, what: what[k], x: (s[0] + s[2]) / 2, y: (s[1] + s[3]) / 2 });
    }
    for (let k = 0; k < (t === "village" ? 2 : 4 + Math.floor(R() * 4)) && segs.length; k++) {
      const s = segs[Math.floor(R() * segs.length)], len = Math.hypot(s[2] - s[0], s[3] - s[1]) || 1;
      out.benches.push({ x: (s[0] + s[2]) / 2 - ((s[3] - s[1]) / len) * 12, y: (s[1] + s[3]) / 2 + ((s[2] - s[0]) / len) * 12, a: Math.atan2(s[3] - s[1], s[2] - s[0]) });
    }
    if (out.square) for (const an of [0.5, 2.6, 4.4]) out.benches.push({ x: out.square.x + Math.cos(an) * (out.square.r - 18), y: out.square.y + Math.sin(an) * (out.square.r - 18), a: an + Math.PI / 2 });
    const nTrees = { garden: 40, park: 34, works: 6, centre: 12, river: 18, grid: 16, village: 14 }[t];
    for (let k = 0; k < nTrees; k++) {
      if (t === "park" && k < 30) { const pk = out.parks[0], an = R() * Math.PI * 2, d = Math.sqrt(R()) * pk.r * 0.9; out.trees.push([pk.x + Math.cos(an) * d, pk.y + Math.sin(an) * d, 9 + R() * 7]); continue; }
      if (!segs.length) break;
      const s = segs[Math.floor(R() * segs.length)], f = R();
      out.trees.push([s[0] + (s[2] - s[0]) * f + (R() - 0.5) * 30, s[1] + (s[3] - s[1]) * f + (R() - 0.5) * 30, 6 + R() * 5]);
    }
    detailCache.set(a.key, out);
    return out;
  }

  /* ===================== 4. Memory ===================== */
  // Everything this browser remembers, in one object, saved as JSON in
  // localStorage. Wrapped in try: some browsers block storage.
  const KEY = "oso-region-v4";
  const firstTown = towns.slice().sort((p, q) => dist(p, CITY) - dist(q, CITY))[0];
  const fresh = () => ({ known: ["city", firstTown.key], grewAt: 1, areas: {}, links: {}, segFixed: {}, totals: { reported: 0, fixed: 0 },
                         fixedLog: [], ideas: [], impact: { added: 0, fixed: 0 }, visits: 0 });
  let S;
  try { S = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { S = fresh(); }
  S.visits++;
  const known = new Set(S.known);
  let dirty = true;
  const remember = () => { dirty = true; };
  setInterval(() => { if (!dirty) return; S.known = [...known]; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* not saved */ } dirty = false; }, 3000);
  const isKnown = (a) => known.has(a.place.key);
  const areaState = (a) => (S.areas[a.key] ||= { c: a.base, fixed: 0, busy: 0, rd: 0 });
  const stateOf = (v) => (v < 0.45 ? "weak" : v < 0.75 ? "fair" : "good");
  const linkCond = (l) => S.links[l.key] ?? l.base;
  const linkOpen = (l) => known.has(l.a.key) && known.has(l.b.key);

  /* ===================== 5. Theme ===================== */
  const root = document.documentElement;
  try { const t = localStorage.getItem("oso-theme"); if (t) root.dataset.theme = JSON.parse(t); } catch { /* follow the system */ }
  $(".theme").addEventListener("click", () => {
    const now = root.dataset.theme || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
    root.dataset.theme = now === "light" ? "dark" : "light";
    try { localStorage.setItem("oso-theme", JSON.stringify(root.dataset.theme)); } catch { /* fine */ }
  });

  /* ===================== 6. Drawing ===================== */
  const svg = $(".map-svg");
  const defs = add(svg, "defs");
  { const p = add(defs, "pattern", { id: "open", width: 36, height: 36, patternUnits: "userSpaceOnUse" }); add(p, "circle", { cx: 18, cy: 18, r: 1.8, style: "fill: var(--faint)", opacity: 0.6 }); }
  add(add(defs, "clipPath", { id: "cityclip" }), "path", { d: blob(0, 0, CITY.r, 0.05, 2) });
  const fogGrad = add(defs, "radialGradient", { id: "fog", gradientUnits: "userSpaceOnUse", cx: 0, cy: 0, r: 4000 });
  const fogIn = add(fogGrad, "stop", { offset: 0.5, style: "stop-color: var(--ground); stop-opacity: 0" });
  add(fogGrad, "stop", { offset: 1, style: "stop-color: var(--ground); stop-opacity: 0.94" });

  const world = add(svg, "g");
  add(world, "rect", { x: -1e5, y: -1e5, width: 2e5, height: 2e5, class: "c-open" });
  const gLand = add(world, "g"), gStreets = add(world, "g", { class: "lvl-detail" }), gLinks = add(world, "g"), gThings = add(world, "g", { class: "lvl-detail" }),
        gFog = add(world, "g", { class: "fog" }), gLabels = add(world, "g"), gDyn = add(world, "g", { class: "lvl-mid" });
  add(gFog, "rect", { x: -1e5, y: -1e5, width: 2e5, height: 2e5, fill: "url(#fog)" });

  const recs = new Map();                           // what's drawn for each area, by key
  const linkEls = new Map();
  let level = "mid", clearR = 0;

  // The fog clears round everything you've mapped.
  function updateFog() {
    clearR = Math.max(...places.filter((p) => known.has(p.key)).map((p) => dist(p, CITY) + p.r)) + 350;
    const fogR = clearR + 1700;
    fogGrad.setAttribute("r", fogR); fogIn.setAttribute("offset", (clearR / fogR).toFixed(3));
  }

  function drawAll() {
    for (const g of [gLand, gStreets, gLinks, gThings, gLabels]) g.innerHTML = "";
    recs.clear(); linkEls.clear();
    // The city: one outline, quarters inside it that touch.
    add(gLand, "path", { d: blob(0, 0, CITY.r, 0.05, 2), class: "h-land h-fair" });
    for (const q of quarters) {
      const cell = poly(cellOf(q)) + "Z";
      const rec = newRec(q);
      rec.wash = add(gLabels, "path", { d: cell, "clip-path": "url(#cityclip)", class: "h-wash" });
      add(gLand, "path", { d: cell, "clip-path": "url(#cityclip)", class: "q-edge lvl-mid" });
      rec.nameY = q.y - 50; rec.nameW = q.name.length * 20;
      label(gLabels, q.x, rec.nameY, q.name, "q-name");
      label(gLabels, q.x, rec.nameY + 28, q.type.name, "h-type");
      ringFor(rec, q.x + rec.nameW / 2 + 30, rec.nameY - 11);
    }
    label(gLabels, 0, 80, "The city", "city-far");
    // The city's own roads and the river.
    add(gStreets, "path", { d: RIVER.map((p, k) => (k ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1)).join(""), class: "c-water" });
    add(gStreets, "path", { d: CITY_ROADS.map(line).join("") + poly(RING), class: "c-major" });
    // Towns and villages: mapped ones in full, others only as a shape in the fog.
    for (const o of others) {
      const outline = blob(o.x, o.y, o.r, 0.1, o.seed % 97);
      if (!known.has(o.key)) { add(gLand, "path", { d: outline, class: "u-place" }); continue; }
      const rec = newRec(o), small = o.kind === "village";
      rec.edge = add(gLand, "path", { d: outline, class: "h-land" });
      rec.wash = add(gLabels, "path", { d: outline, class: "h-wash" });
      const far = add(gLabels, "text", { x: o.x, y: o.y - (small ? 0 : 20), class: "h-far", "text-anchor": "middle", style: small ? "font-size: 90px" : "" });
      const [w1, ...w2] = o.name.split(" ");
      add(far, "tspan", { x: o.x }).textContent = w1;
      add(far, "tspan", { x: o.x, dy: small ? 88 : 118 }).textContent = w2.join(" ");
      rec.nameY = o.y - o.r * (small ? 0.2 : 0.55); rec.nameW = o.name.length * (small ? 18 : 27);
      label(gLabels, o.x, rec.nameY, o.name, small ? "v-name" : "h-name");
      label(gLabels, o.x, rec.nameY + (small ? 26 : 30), small ? "Village" : "Town · " + o.type.name.toLowerCase(), "h-type");
      ringFor(rec, o.x + rec.nameW / 2 + 30, rec.nameY - 12);
    }
    for (const l of links) { linkEls.set(l.key, add(gLinks, "path", { d: l.d, "data-layer": KINDS[l.kind].layer })); paintLink(l); }
    for (const rec of recs.values()) paintArea(rec.a);
    for (const rec of recs.values()) addDetail(rec);
    drawCentre();
    updateFog();
  }
  function newRec(a) { const rec = { a, pb: new Map(), shown: areaState(a).c }; recs.set(a.key, rec); return rec; }
  function ringFor(rec, x, y) {
    rec.ringAt = { x, y };
    add(gLabels, "circle", { cx: x, cy: y, r: 18, class: "ring-bg" });
    rec.ring = add(gLabels, "path", { class: "ring" });
    drawRing(rec);
  }
  // Streets and things of one area.
  function addDetail(rec) {
    const a = rec.a, d = detail(a);
    for (const pk of d.parks) add(gStreets, "path", { d: blob(pk.x, pk.y, pk.r, 0.15, pk.x), class: "c-park" });
    const bad = new Set(d.problems.filter((q) => !S.segFixed[a.key + ":" + q.idx]).map((q) => q.idx));
    add(gStreets, "path", { d: d.segs.map((s, k) => (bad.has(k) ? "" : line(s))).join(""), class: "c-minor" });
    for (const q of d.problems) if (bad.has(q.idx)) { const s = d.segs[q.idx]; rec.pb.set(q.idx, add(gStreets, "line", { x1: s[0], y1: s[1], x2: s[2], y2: s[3], class: "pb pb-" + q.what })); }
    if (d.mains.length) add(gStreets, "path", { d: d.mains.map(line).join(""), class: "c-major" });
    add(gThings, "path", { d: circles(d.trees), class: "c-tree" });
    add(gThings, "path", { d: d.benches.map((b) => { const cx = Math.cos(b.a) * 11, sy = Math.sin(b.a) * 11, nx = -Math.sin(b.a) * 5, ny = Math.cos(b.a) * 5;
      return `M${b.x - cx} ${b.y - sy}L${b.x + cx} ${b.y + sy}M${b.x - cx + nx} ${b.y - sy + ny}L${b.x + cx + nx} ${b.y + sy + ny}`; }).join(""), class: "t-bench" });
    if (d.square && d.square !== SQUARE) {
      add(gThings, "circle", { cx: d.square.x, cy: d.square.y, r: d.square.r, class: "t-square" });
      add(gThings, "rect", { x: d.square.x - 10, y: d.square.y - 10, width: 20, height: 20, rx: 3, class: "t-event" });
      label(gThings, d.square.x, d.square.y + 30, "Square: events", "t-label");
    }
    const h = d.hub;
    add(gThings, "path", { d: `M${h.x - 18} ${h.y + 14}V${h.y - 6}L${h.x} ${h.y - 20}L${h.x + 18} ${h.y - 6}V${h.y + 14}Z`, class: "t-hub" });
    add(gThings, "rect", { x: h.x - 5, y: h.y - 2, width: 10, height: 10, rx: 2, class: "t-hubdot" });
    label(gThings, h.x, h.y + 34, "Hub: ijs and tools", "t-label");
    rec.busy = add(gThings, "g");
    drawBusy(rec);
  }
  // The main square, the town hall and the café.
  function drawCentre() {
    add(gThings, "circle", { cx: SQUARE.x, cy: SQUARE.y, r: SQUARE.r, class: "t-square" });
    add(gThings, "rect", { x: -12, y: -12, width: 24, height: 24, rx: 3, class: "t-event" });
    label(gThings, 0, 36, "Main square: events", "t-label");
    const H = HALL;
    add(gThings, "path", { d: `M${H.x - 70} ${H.y - 30}L${H.x} ${H.y - 62}L${H.x + 70} ${H.y - 30}ZM${H.x - 70} ${H.y - 30}H${H.x + 70}V${H.y + 38}H${H.x - 70}Z` + [0, 1, 2, 3, 4].map((k) => `M${H.x - 48 + k * 24} ${H.y - 18}V${H.y + 30}`).join(""), class: "t-hall" });
    label(gThings, H.x, H.y + 64, "Town hall: work with us", "t-label");
    const C = CAFE;
    add(gThings, "rect", { x: C.x - 14, y: C.y - 10, width: 28, height: 24, rx: 5, class: "t-cafe" });
    add(gThings, "path", { d: `M${C.x + 14} ${C.y - 3}a7 7 0 0 1 0 12M${C.x - 6} ${C.y - 16}q4 -6 0 -12M${C.x + 4} ${C.y - 16}q4 -6 0 -12`, class: "t-steam" });
    label(gThings, C.x, C.y + 38, "Café: buy us a coffee", "t-label");
  }
  function drawBusy(rec) {
    const b = detail(rec.a).busy, st = areaState(rec.a);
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
  function paintArea(a) {
    const rec = recs.get(a.key);
    if (!rec) return;
    const s = stateOf(areaState(a).c);
    if (rec.edge) rec.edge.setAttribute("class", "h-land h-" + s);
    rec.wash.setAttribute("class", "h-wash h-" + s);
    rec.ring.setAttribute("class", "ring h-" + s);
  }
  function paintLink(l) {
    const el = linkEls.get(l.key);
    if (el) el.setAttribute("class", `l-line ${linkOpen(l) ? "l-" + stateOf(linkCond(l)) : "l-unknown"}${l.kind === "green" ? " l-green" : ""}`);
  }
  function drawRing(rec) {
    const { x, y } = rec.ringAt, r = 18, an = clamp(rec.shown, 0.001, 0.999) * Math.PI * 2;
    rec.ring.setAttribute("d", `M${x} ${y - r}A${r} ${r} 0 ${an > Math.PI ? 1 : 0} 1 ${(x + Math.sin(an) * r).toFixed(1)} ${(y - Math.cos(an) * r).toFixed(1)}`);
  }
  // A place gets mapped: the fog clears round it, it gets drawn, people move in.
  function discover(p, message) {
    if (known.has(p.key)) return;
    known.add(p.key); remember();
    drawAll(); populate(p);
    feed(message, "brand");
  }

  /* ===================== 7. People ===================== */
  // Residents wander round their area; in the city they sometimes walk to
  // another quarter. Explorers walk out along a connection into the fog.
  // Crews walk from the hub to a report and back. Each leaves a short trace.
  const NAMES = ["Ada", "Sam", "Noor", "Jules", "Mo", "Lea", "Tomás", "Iris", "Kofi", "Mei", "Ravi", "Fenna", "Yusuf", "Lotte", "Ines", "Bram", "Zoë", "Amir"];
  const people = [];
  let explorer = null;
  function spotIn(a) { const s = pick(detail(a).segs); return s ? { x: s[0], y: s[1] } : { x: a.x + rnd(-50, 50), y: a.y + rnd(-50, 50) }; }
  function newPerson(kind, a, at) {
    const p = { kind, area: a, name: pick(NAMES), wait: rnd(0, 3000), speed: kind === "crew" ? rnd(80, 100) : rnd(22, 40), doing: "out for a walk", path: [], ...(at || spotIn(a)) };
    p.tx = p.x; p.ty = p.y;
    p.el = add(gDyn, "circle", { cx: p.x, cy: p.y, r: kind === "crew" ? 8 : 6.5, class: kind === "crew" ? "p-crew" : "p-person" });
    people.push(p);
    return p;
  }
  function populate(place) {
    for (const a of place.areas) for (let n = 0; n < (a.typeId === "centre" ? 4 : place.kind === "village" ? 1 : 2); n++) chooseNext(newPerson("resident", a));
  }
  function chooseNext(p) {
    if (p.area.kind === "quarter" && Math.random() < 0.1) { p.area = pick(quarters); p.doing = `walking over to ${p.area.name}`; }
    else p.doing = "out for a walk";
    const s = spotIn(p.area); p.tx = s.x; p.ty = s.y;
    return p;
  }
  // Send someone from a place out along a connection to a place nobody has mapped.
  function sendExplorer(place) {
    const l = linksOf(place).find((x) => !known.has(other(x, place).key));
    if (!l || explorer) return;
    const target = other(l, place), from = place === CITY ? nearestQuarter(l.at(l.a === place ? 0 : 1)) : place;
    const p = newPerson("resident", from, { ...detail(from).hub });
    p.el.setAttribute("class", "p-explorer"); p.name = pick(NAMES); p.wait = 0; p.speed = 70;
    p.doing = "exploring along the " + KINDS[l.kind].word;
    const ts = Array.from({ length: 21 }, (_, k) => k / 20), seq = l.a === place ? ts : ts.reverse();
    p.path = [...seq.map((t) => l.at(t)), { x: target.x, y: target.y }];
    const first = p.path.shift(); p.tx = first.x; p.ty = first.y;
    p.exploring = target; explorer = p;
    feed(`${p.name} set off from ${from.name} to explore. Follow the dot on the ${KINDS[l.kind].word}.`, "brand");
    refreshCard();
  }
  function movePeople(dt) {
    for (let n = people.length - 1; n >= 0; n--) {
      const p = people[n];
      if (p.wait > 0) { p.wait -= dt; continue; }
      const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), step = (p.speed * dt) / 1000;
      if (d > step && !still()) { p.x += (dx / d) * step; p.y += (dy / d) * step; }
      else {
        p.x = p.tx; p.y = p.ty;
        if (p.path.length) { const nx = p.path.shift(); p.tx = nx.x; p.ty = nx.y; }
        else if (p.kind === "crew") { if (p.report) crewArrived(p); else { p.el.remove(); people.splice(n, 1); } continue; }
        else if (p.exploring) {
          const t = p.exploring; p.exploring = null; explorer = null;
          p.area = t.areas[0]; p.el.setAttribute("class", "p-person");
          discover(t, `${p.name} made it through the fog and mapped ${t.name}, a ${t.kind}.`);
          refreshCard();
        } else { p.wait = rnd(800, 6000); chooseNext(p); }
      }
      p.el.setAttribute("cx", p.x.toFixed(1)); p.el.setAttribute("cy", p.y.toFixed(1));
    }
  }
  // Traces: short-lived marks that show who did what.
  const traces = [];
  function trace(els, ms) { traces.push({ els, until: performance.now() + ms }); }
  function liveTraces(now) {
    for (let n = traces.length - 1; n >= 0; n--) {
      const t = traces[n], left = t.until - now;
      if (left <= 0) { t.els.forEach((e) => e.remove()); traces.splice(n, 1); continue; }
      if (t.grow) { const k = 1 - left / t.ms; t.els[0].setAttribute("r", (20 + k * 60).toFixed(1)); t.els[0].setAttribute("opacity", (1 - k).toFixed(2)); }
      else if (left < 800) t.els.forEach((e) => e.setAttribute("opacity", (left / 800).toFixed(2)));
    }
  }
  function glow(x, y, cls, ms) { if (still()) return; const el = add(gDyn, "circle", { cx: x, cy: y, r: 20, class: cls }); traces.push({ els: [el], until: performance.now() + ms, ms, grow: true }); }

  /* ===================== 8. Reports ===================== */
  // A report is a record: what, where, who noticed it, and when it reached
  // each step. It carries a ring of five parts that fill in as it goes.
  const COLOURS = ["var(--accent)", "var(--ijs)", "var(--nature)", "var(--care)", "var(--furniture)"];
  const STAGES = ["Noticed", "Shared", "Understood", "Planned", "Fixed"];
  const reports = [];
  let nextId = 1, followId = 0;
  const stageTime = (r) => [rnd(4, 7), rnd(3, 5), rnd(4, 6), (4 - r.sev) * rnd(3, 5) + rnd(2, 3)][r.stage] * 1000;
  const noticedAt = [];

  function record(r) {
    const rep = { id: nextId++, stage: 0, crewOut: false, fixed: 0, mine: false, times: [Date.now()], ...r };
    rep.t = stageTime(rep);
    rep.g = add(gDyn, "g");
    rep.arcs = [0, 1, 2, 3, 4].map((k) => {
      const a0 = ((-90 + k * 72 + 6) * Math.PI) / 180, a1 = ((-90 + (k + 1) * 72 - 6) * Math.PI) / 180, Rr = 17;
      return add(rep.g, "path", { d: `M${(rep.x + Math.cos(a0) * Rr).toFixed(1)} ${(rep.y + Math.sin(a0) * Rr).toFixed(1)}A${Rr} ${Rr} 0 0 1 ${(rep.x + Math.cos(a1) * Rr).toFixed(1)} ${(rep.y + Math.sin(a1) * Rr).toFixed(1)}`, class: "r-seg" });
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

  // Someone notices something where they are.
  function somebodyNotices() {
    const pool0 = people.filter((p) => p.kind === "resident" && !p.exploring && p.wait <= 0);
    const inView = pool0.filter(onScreen), pool = inView.length ? inView : pool0;
    if (!pool.length) return null;
    const who = pick(pool), a = who.area, d = detail(a), st = areaState(a), roll = Math.random();
    const weak = linksOf(a.place).filter((l) => linkOpen(l) && linkCond(l) < 0.75 && !openOn((r) => r.link === l));
    const probs = d.problems.filter((q) => !S.segFixed[a.key + ":" + q.idx] && !openOn((r) => r.pb === q));
    let r;
    if (roll < 0.18 && weak.length) {
      const l = pick(weak), o = other(l, a.place), t = l.a === a.place ? rnd(0.05, 0.3) : rnd(0.7, 0.95), p = l.at(t);
      r = { kind: "unsafe", link: l, sev: linkCond(l) < 0.45 ? 3 : 2, ...p, text: { road: `No safe way across the road to ${nm(o)}`, path: `The footpath to ${nm(o)} is broken and dark`, green: `The green corridor to ${nm(o)} is cut by a road` }[l.kind] };
    } else if (roll < 0.42 && probs.length) {
      const q = pick(probs);
      r = { kind: "unsafe", pb: q, sev: 3, x: q.x, y: q.y, text: { curb: "High curb, no way across with a wheelchair", steps: "Only steps here, no ramp", rough: "Paving too broken to roll or skate" }[q.what] };
    } else if (roll < 0.56 && !st.rd && !openOn((x) => x.busy && x.area === a)) {
      r = { kind: "broken", busy: true, sev: 3, x: d.busy.x + rnd(-8, 8), y: d.busy.y + rnd(-8, 8), text: st.busy ? "The busy crossing is broken again" : "Crossing light broken at the busy crossing" };
    } else {
      r = { kind: pick(["broken", "broken", "unsafe", "nature"]), sev: pick([1, 2, 2, 3]), x: who.x + rnd(-25, 25), y: who.y + rnd(-25, 25) };
      r.text = { broken: pick(["Lamp out for weeks", "Bench slats broken", "Bin overflowing every weekend", "Sign knocked over", "Drain blocked with leaves", "Bike rack bent"]),
                 unsafe: pick(["Crossing too dark at night", "Tree root lifting the pavement", "Cars too fast on this street"]),
                 nature: pick(["Birds nesting in the hedge", "Bees all over the verge", "A fox den by the path", "Hedgehogs crossing here at night"]) }[r.kind];
      if (r.kind === "nature") r.sev = 1;
    }
    r.area = a; r.by = who.name;
    const rep = record(r);
    who.wait = 3500; who.doing = `noticed: ${lcFirst(rep.text)}`;
    // The trace: a line from the person to what they noticed, and their name.
    trace([add(gDyn, "line", { x1: who.x, y1: who.y, x2: rep.x, y2: rep.y, class: "tr-line" }), label(gDyn, who.x, who.y - 16, who.name + " noticed", "tr-tag")], 4500);
    feed(`${rep.by} noticed in ${a.name}: ${lcFirst(rep.text)}.`, "brand");
    return rep;
  }

  let nextNotice = 2500;
  function moveReports(dt) {
    nextNotice -= dt;
    if (nextNotice <= 0) {
      if (reports.filter((r) => !r.fixed).length < 9) somebodyNotices();
      nextNotice = -Math.log(1 - Math.random()) * 7000 + 1500;          // uneven gaps, calm on average
    }
    for (const r of reports) {
      if (r.fixed || r.crewOut) continue;
      r.t -= dt;
      if (r.t > 0) continue;
      if (r.stage < 3) {
        r.stage++; r.times[r.stage] = Date.now(); r.t = stageTime(r); paintReport(r);
        if (r.stage === 1) { const h = detail(r.area).hub; glow(h.x, h.y, "t-pulse", 1500); }
        if (r.stage === 3) {
          r.planner = pick(NAMES);
          if (r.busy && areaState(r.area).busy >= 2) { r.redesign = true; feed(`${r.planner} planned it in ${r.area.name}: the busy crossing has broken three times. Redesign, not repair.`, "care"); }
          else if (r.sev === 3) feed(`${r.planner} planned it first: ${lcFirst(r.text)}.`, "care");
        }
        stepReached(r);
      } else {                                         // planned: a crew walks out from the hub, and you see the way it goes
        r.crewOut = true;
        const h = detail(r.area).hub, crew = newPerson("crew", r.area, { ...h });
        crew.wait = 0; crew.tx = r.x; crew.ty = r.y; crew.report = r; crew.doing = `on the way to fix: ${lcFirst(r.text)}`;
        crew.pathEl = add(gDyn, "line", { x1: h.x, y1: h.y, x2: r.x, y2: r.y, class: "tr-path" });
      }
    }
    for (let n = reports.length - 1; n >= 0; n--) {    // fixed reports fade, then go
      const r = reports[n];
      if (r.fixed && performance.now() - r.fixed > 8000) { r.g.remove(); reports.splice(n, 1); }
      else if (r.fixed) r.g.setAttribute("opacity", (1 - (performance.now() - r.fixed) / 8000).toFixed(2));
    }
  }
  let nudged = false;
  function crewArrived(crew) {
    const r = crew.report, a = r.area, st = areaState(a), rec = recs.get(a.key);
    crew.pathEl?.remove();
    r.fixed = performance.now(); r.stage = 4; r.times[4] = Date.now(); paintReport(r);
    glow(r.x, r.y, "tr-glow", 1300);
    st.c = Math.min(1, st.c + 0.03 + 0.02 * r.sev); st.fixed++;
    if (r.link) { S.links[r.link.key] = Math.min(1, linkCond(r.link) + 0.25); paintLink(r.link); feed(`Better now: the ${KINDS[r.link.kind].word} between ${nm(r.link.a)} and ${nm(r.link.b)}.`, KINDS[r.link.kind].layer); }
    if (r.pb) { S.segFixed[a.key + ":" + r.pb.idx] = 1; rec?.pb.get(r.pb.idx)?.setAttribute("class", "c-minor"); }
    if (r.busy) {
      if (r.redesign) { st.rd = 1; feed(`Redesigned in ${a.name}: the busy crossing is a raised crossing now, an open design. No more repairs needed there.`, "routes"); }
      else st.busy++;
      if (rec?.busy) drawBusy(rec);
    }
    if (!r.link && !r.redesign) feed(`Fixed in ${a.name}: ${lcFirst(r.text).replace(/ again$/, "")}.`, "furniture");
    S.totals.fixed++; S.fixedLog.unshift({ text: r.text, where: a.name, when: Date.now() }); S.fixedLog.length = Math.min(S.fixedLog.length, 30);
    if (r.mine) {
      S.impact.fixed++; showImpact();
      if (!nudged) { nudged = true; setTimeout(() => feed("If you like how that went, the café on the main square takes coffees. It keeps this open.", "care"), 2500); }
    }
    paintArea(a); remember(); stepReached(r);
    crew.report = null; crew.tx = detail(a).hub.x; crew.ty = detail(a).hub.y; crew.doing = "heading back to the hub";
  }
  // Wear: places slowly get worse when nobody looks after them.
  setInterval(() => {
    for (const a of areas) if (isKnown(a)) { const st = areaState(a); st.c = Math.max(0.12, st.c - 0.005); paintArea(a); }
    for (const l of links) if (linkOpen(l)) { S.links[l.key] = Math.max(0.1, linkCond(l) - 0.003); paintLink(l); }
    remember();
  }, 15000);
  function liveRings() {
    if (level === "far") return;
    for (const rec of recs.values()) {
      const target = areaState(rec.a).c;
      if (Math.abs(target - rec.shown) < 0.001) continue;
      rec.shown += (target - rec.shown) * (still() ? 1 : 0.06);
      drawRing(rec);
    }
  }

  /* ===================== 9. Feed ===================== */
  const feedEl = $(".feed");
  function feed(str, layer) {
    const p = document.createElement("p");
    p.textContent = str;                            // text, never HTML: visitors' words can end up here
    p.dataset.layer = layer;
    feedEl.append(p);
    while (feedEl.children.length > 3) feedEl.firstChild.remove();
    [...feedEl.children].forEach((c, i, all) => c.classList.toggle("old", i < all.length - 1));
  }

  /* ===================== 10. Camera ===================== */
  const map = $(".map");
  let vw = innerWidth, vh = innerHeight, lastInput = 0;
  const fitZoom = () => (vw <= 704 ? clamp(vw / 1150, 0.31, 0.9) : clamp(Math.min(vw / 2600, vh / 1700), 0.36, 0.9));
  const PRESET = { far: () => (vw <= 704 ? 0.07 : 0.12), mid: fitZoom, near: () => 1.25 };
  const startView = (z) => (vw <= 704 ? { x: 0, y: -60 / z, z } : { x: -200 / z, y: 20 / z, z });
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
  // Three zoom levels: far is the masterplan, mid is an area, near is objects.
  function setLevel() {
    const now = cam.z < 0.3 ? "far" : cam.z >= 0.95 ? "near" : "mid";
    if (now === level) return;
    level = now;
    svg.classList.remove("z-far", "z-mid", "z-near"); svg.classList.add("z-" + level);
    $$("[data-level]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.level === level)));
    fillKey();
  }
  $$("[data-level]").forEach((b) => b.addEventListener("click", () => { lastInput = performance.now(); flyTo(level === "far" && b.dataset.level !== "far" ? 0 : cam.x, level === "far" && b.dataset.level !== "far" ? 0 : cam.y, PRESET[b.dataset.level]()); }));
  // The drift home: if you leave the map far past what's mapped, it eases back.
  function driftHome(now) {
    if (pointers.size || flight || followId || now - lastInput < 2500) return;
    const d = Math.hypot(cam.x, cam.y), limit = clearR + 200;
    if (d <= limit) return;
    const k = still() ? 1 : 0.015, move = (d - limit) * k;
    cam.x -= (cam.x / d) * move; cam.y -= (cam.y / d) * move;
  }

  /* ===================== 11. Key ===================== */
  // The map key changes with the zoom level, so it only shows what you can see.
  const KEY_ITEMS = {
    far: ["The masterplan", [
      [`<rect x="4" y="3" width="32" height="18" rx="5" style="fill: var(--nature); opacity: .5"/>`, "A place in good condition"],
      [`<rect x="4" y="3" width="32" height="18" rx="5" style="fill: var(--faint); opacity: .6"/>`, "Fair condition"],
      [`<rect x="4" y="3" width="32" height="18" rx="5" style="fill: var(--problem); opacity: .5"/>`, "Needs work"],
      [`<path d="M2 12 H38" style="stroke: var(--routes); stroke-width: 6"/>`, "Road or footpath in good condition"],
      [`<path d="M2 12 H38" style="stroke: var(--nature); stroke-width: 6"/>`, "Green corridor in good condition"],
      [`<path d="M2 12 H38" style="stroke: var(--problem); stroke-width: 2.5; stroke-dasharray: 2 5"/>`, "A connection that needs work"],
      [`<rect x="4" y="3" width="32" height="18" rx="5" style="fill: var(--ground); stroke: var(--faint); stroke-dasharray: 2 4"/>`, "Fog: not explored yet"],
    ]],
    mid: ["Streets and people", [
      [`<circle cx="20" cy="12" r="5" style="fill: var(--care)"/><circle cx="20" cy="12" r="10" style="fill: none; stroke: var(--accent); stroke-width: 3; stroke-dasharray: 9 4"/>`, "A report. Its ring fills in: noticed, shared, understood, planned, fixed"],
      [`<circle cx="20" cy="12" r="5" style="fill: var(--text)"/>`, "A resident. Hover to see what they're doing"],
      [`<circle cx="8" cy="12" r="5" style="fill: var(--furniture)"/><path d="M14 12 H38" style="stroke: var(--furniture); stroke-width: 2; stroke-dasharray: 4 4"/>`, "A crew, on its way from the hub"],
      [`<path d="M10 20 V9 L20 2 L30 9 V20 Z" style="fill: none; stroke: var(--ijs); stroke-width: 2.5"/>`, "Hub: the area's own ijs server, tools and crew"],
      [`<path d="M20 4 A8 8 0 1 1 12 12" style="fill: none; stroke: var(--text); stroke-width: 3"/>`, "Condition of the area, next to its name"],
      [`<circle cx="20" cy="12" r="9" style="fill: none; stroke: var(--accent); stroke-width: 2.5; stroke-dasharray: 1.5 4"/>`, "Square: events and workshops"],
      [`<rect x="13" y="6" width="14" height="12" rx="3" style="fill: var(--care)"/>`, "Café: buy us a coffee"],
      [`<path d="M2 12 H38" style="stroke: var(--problem); stroke-width: 3; stroke-dasharray: 2 5"/>`, "A street that doesn't work for a wheelchair or skateboard (pick one in an area's card)"],
    ]],
    near: ["Objects", [
      [`<path d="M8 10 H32 M8 15 H32" style="stroke: var(--furniture); stroke-width: 2.5"/>`, "Bench: click for its open design"],
      [`<circle cx="20" cy="12" r="9" style="fill: none; stroke: var(--problem); stroke-width: 2.5; stroke-dasharray: 3 4"/>`, "Busy crossing that keeps breaking"],
      [`<rect x="11" y="3" width="18" height="18" rx="3" style="fill: none; stroke: var(--routes); stroke-width: 2.5"/><path d="M14 9 H26 M14 15 H26" style="stroke: var(--routes); stroke-width: 2"/>`, "Raised crossing: redesigned, click for its design"],
      [`<path d="M10 20 V9 L20 2 L30 9 V20 Z" style="fill: none; stroke: var(--ijs); stroke-width: 2.5"/>`, "Hub: where reports are shared and planned"],
      [`<path d="M4 20 H36 V9 L20 2 L4 9 Z" style="fill: none; stroke: var(--accent); stroke-width: 2.5"/>`, "Town hall: work with us"],
      [`<circle cx="20" cy="12" r="7" style="fill: var(--nature); opacity: .5"/>`, "Tree"],
    ]],
  };
  const keyBtn = $(".key-btn"), keyEl = $(".key");
  function fillKey() {
    const [title, items] = KEY_ITEMS[level];
    $(".key-title").textContent = "Key: " + title.toLowerCase();
    // our own fixed SVG snippets and words only, never visitor text
    $(".key-list").innerHTML = items.map(([icon, text]) => `<li><svg viewBox="0 0 40 24" aria-hidden="true">${icon}</svg><span>${text}</span></li>`).join("");
  }
  function toggleKey(open) {
    keyEl.hidden = !open; keyBtn.setAttribute("aria-expanded", String(open));
    if (open) fillKey();
  }
  keyBtn.addEventListener("click", () => toggleKey(keyEl.hidden));
  $(".open-key").addEventListener("click", () => toggleKey(true));

  /* ===================== 12. Cards ===================== */
  const card = $(".card");
  let openId = null, openArea = null;
  const SHORTCUTS = [["home", "The city", "brand"], ["how", "How it works", "brand"], ["designs", "Designs", "furniture"], ["planned", "What's planned", "brand"], ["townhall", "Work with us", "brand"], ["support", "Support us", "care"]];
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
  // Support: the coffee button in the intro opens the support card; the buttons
  // in the card go to the donation page, or send an email until there is one.
  $(".hello .donate").addEventListener("click", (e) => { e.preventDefault(); showArticle("support"); });
  const donateReady = !DONATE.startsWith("YOUR-");
  for (const a of $$("#support .donate")) {
    a.href = donateReady ? DONATE : `mailto:${CONTACT}?subject=${encodeURIComponent("Supporting Open Source Outside")}`;
    if (donateReady) { a.target = "_blank"; a.rel = "noopener"; }
  }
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
    card.hidden = true; openId = null; openArea = null; document.body.classList.remove("card-open");
    svg.classList.remove("show-plans");
    if (mode !== "walk") $('[data-mode="walk"]').click();       // the street colours belong to the open card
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
  const cap = (s) => s[0].toUpperCase() + s.slice(1);

  // An area's card
  function openAreaCard(a, fly) {
    openArea = a;
    showArticle("hood");
    if (fly) { const z = Math.max(cam.z, fitZoom()), t = besideCard(a.x, a.y, z); flyTo(t.x, t.y, z); }
  }
  function fillArea() {
    const a = openArea, st = areaState(a), d = detail(a), s = stateOf(st.c), pl = a.place;
    $(".hood-kicker").textContent = a.kind === "quarter" ? `${a.type.name}, a quarter of the city` : a.kind === "town" ? `A town · ${a.type.name.toLowerCase()}` : "A village";
    $(".hood-name").textContent = a.name;
    $(".hood-lead").textContent = a.type.lead;
    const m = $(".meter"); m.dataset.layer = STATE_LAYER[s]; m.querySelector(".meter-fill").style.width = Math.round(st.c * 100) + "%";
    $(".hood-meter-text").textContent = `Condition ${Math.round(st.c * 100)}%: ${STATE_WORD[s]}. Fixes push it up, wear pulls it down.`;
    const facts = $(".hood-facts"); facts.innerHTML = "";
    const open = reports.filter((r) => !r.fixed && r.area === a).length;
    facts.append(...list([
      { text: "Open reports", v: String(open) }, { text: "Fixed here", v: String(st.fixed) },
      { text: "Benches", v: String(d.benches.length) }, { text: "Square for events", v: d.square ? "yes" : "no" },
      { text: "Busy crossing", v: st.rd ? "redesigned" : st.busy ? `fixed ${st.busy}×` : "worn" },
    ], (f) => f.v).children);
    $(".hood-links-title").textContent = a.kind === "quarter" ? "The city's connections" : "Connections";
    const box = $(".hood-links"); box.innerHTML = "";
    box.append(list(linksOf(pl).map((l) => ({ text: `${cap(KINDS[l.kind].word)} to ${known.has(other(l, pl).key) ? nm(other(l, pl)) : "somewhere in the fog"}`, l })),
      (it) => (linkOpen(it.l) ? STATE_WORD[stateOf(linkCond(it.l))] : "not mapped yet")));
    const into = linksOf(pl).some((l) => !known.has(other(l, pl).key)), btn = $(".explore"), note = $(".explore-note");
    btn.hidden = !into || !!explorer;
    note.hidden = !into && !explorer;
    note.textContent = explorer ? `${explorer.name} is out exploring. Follow the dot on the dashed connection.` : "Someone from here walks into the fog. When they arrive, the place is on your map for good.";
    drawRoutes(a);
  }
  $(".explore").addEventListener("click", () => { if (openArea) sendExplorer(openArea.place); });

  // Routes, in the area card: which street sections work for which way of moving.
  const BAD = { walk: [], wheel: ["curb", "steps"], skate: ["rough", "steps"] };
  const MODES = [["walk", "Walking"], ["wheel", "Wheelchair"], ["skate", "Skateboard"]];
  let mode = "walk";
  function drawRoutes(a) {
    const d = detail(a), open = d.problems.filter((q) => !S.segFixed[a.key + ":" + q.idx]), n = d.segs.length || 1;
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
      : b ? `${b} street section${b > 1 ? "s" : ""} here ${b > 1 ? "don't" : "doesn't"} work ${mode === "wheel" ? "in a wheelchair" : "on a skateboard"}. They're red on the map, everywhere. When a report about one gets fixed, it turns back for good.`
      : "Every street section here works now. The fixes did that.";
  }
  $$("[data-mode]").forEach((b) => b.addEventListener("click", () => {
    mode = b.dataset.mode;
    $$("[data-mode]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
    svg.classList.remove("m-walk", "m-wheel", "m-skate"); svg.classList.add("m-" + mode);
    if (openArea) drawRoutes(openArea);
  }));

  // Refresh whatever the open card shows, every second.
  const priority = (r) => r.sev * (r.mine ? 1.1 : 1);
  function refreshCard() {
    if (openId === "hood" && openArea) fillArea();
    if (openId === "how") {
      drawStream();
      const q = $('[data-out="queue"]'); q.innerHTML = "";
      const queue = reports.filter((r) => !r.fixed && r.stage >= 2 && !r.crewOut).sort((a, b) => priority(b) - priority(a));
      q.append(queue.length ? list(queue.map((r) => ({ text: r.text, r })), (it) => it.r.area.name, (it) => (it.r.sev / 3) * 100) : empty("Nothing waiting right now."));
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
    { tool: "ijs", layer: "ijs", where: "In the world: the hub in every area.", items: [["The server's foundation", "building"], ["Photos, notes and maps for one home", "planned"], ["For streets, clubs, libraries and research groups", "planned"]] },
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
    (r) => `<b>Noticed</b> by ${r.by} in ${r.area.name}.`,
    () => "<b>Shared</b> on the area's own server, in the hub.",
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
    $(".follow-where").textContent = "Following a report in " + r.area.name;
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

  /* ===================== 13. Visitors ===================== */
  function showImpact() {
    const el = $(".impact");
    el.hidden = !S.impact.added;
    el.innerHTML = `Your impact: <b>${S.impact.added}</b> reported, <b>${S.impact.fixed}</b> fixed`;
  }
  const showStats = () => ($(".stats-text").textContent = `Your map: ${known.size} of ${places.length} places, ${S.totals.reported} records, ${S.totals.fixed} fixes. Visit ${S.visits}.`);
  setInterval(showStats, 2000);
  // Start fresh: two clicks, because pop-up confirms are blocked in some viewers.
  let armed = 0;
  $(".fresh").addEventListener("click", () => {
    const b = $(".fresh");
    if (performance.now() - armed > 4000) { armed = performance.now(); b.textContent = "Click again to reset your map"; setTimeout(() => (b.textContent = "Start fresh"), 4000); return; }
    try { localStorage.removeItem(KEY); } catch { /* fine */ }
    dirty = false; location.reload();
  });

  const form = $(".report-form");
  let draft = null, draftKind = "unsafe";
  $$("[data-kind]").forEach((b) => b.addEventListener("click", () => {
    draftKind = b.dataset.kind;
    $$("[data-kind]").forEach((o) => o.setAttribute("aria-pressed", String(o === b)));
  }));
  function openForm(px, py, at, area) {
    draft = { at, area }; form.hidden = false;
    form.style.transform = `translate(${clamp(px + 14, 8, vw - form.offsetWidth - 8)}px, ${clamp(py - form.offsetHeight / 2, 8, vh - form.offsetHeight - 60)}px)`;
    $("#report-text").value = ""; $("#report-text").focus();
  }
  const closeForm = () => { form.hidden = true; draft = null; };
  form.querySelector(".cancel").addEventListener("click", closeForm);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!draft) return;
    const words = $("#report-text").value.trim() || { unsafe: "Something unsafe here", broken: "Something broken here", nature: "Wildlife seen here" }[draftKind];
    const r = record({ kind: draftKind, sev: draftKind === "unsafe" ? 3 : draftKind === "broken" ? 2 : 1, ...draft.at, area: draft.area, text: words, mine: true, by: "you" });
    S.impact.added++; showImpact(); remember();
    feed(`Your report in ${draft.area.name}: noticed. Watch its ring fill in.`, "brand");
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

  /* ===================== 14. Input ===================== */
  // What is under a point on screen? Worked out from coordinates, nearest first.
  function whatIsAt(px, py) {
    const p = toWorld(px, py), reach = (n) => Math.max(n, (n * 0.6) / cam.z);
    if (level !== "far") {
      const r = reports.find((x) => !x.fixed && dist(x, p) < reach(18));
      if (r) return { report: r };
      const who = people.find((q) => dist(q, p) < reach(12));
      if (who) return { person: who };
    }
    const a = areaAt(p), rec = a && recs.get(a.key);
    if (a && rec && level === "far") return { area: a, open: true };
    if (rec) {
      if (Math.abs(p.x - a.x) < rec.nameW / 2 + 50 && Math.abs(p.y - rec.nameY + 10) < 30) return { area: a, open: true };
      const d = detail(a), st = areaState(a);
      if (a.typeId === "centre") {
        if (Math.abs(p.x - HALL.x) < 80 && Math.abs(p.y - HALL.y) < 70) return { hall: true };
        if (dist(p, CAFE) < reach(32)) return { cafe: true };
      }
      if (d.square && dist(p, d.square) < d.square.r) return { square: a };
      if (dist(p, d.hub) < reach(30)) return { hub: a };
      if (dist(p, d.busy) < reach(28)) return { busy: a, rd: st.rd, n: st.busy };
      if (d.benches.some((b) => dist(p, b) < reach(16))) return { bench: a };
      const q = d.problems.find((x) => !S.segFixed[a.key + ":" + x.idx] && dist(p, x) < reach(14));
      if (q && mode !== "walk" && BAD[mode].includes(q.what)) return { pb: q };
    }
    for (const l of links) for (let t = 0.04; t < 1; t += 0.04) if (dist(l.at(t), p) < reach(16)) return { link: l };
    if (a && !rec) return { fogged: a };
    if (a) return { area: a, at: p };
    return {};
  }
  const PB_WORDS = { curb: "High curb: a dead end in a wheelchair", steps: "Steps, no ramp", rough: "Broken paving: no good for wheels" };
  function describe(hit) {
    if (hit.report) return `${hit.report.text}. ${STAGES[hit.report.stage]}, in ${hit.report.area.name}. Noticed by ${hit.report.by}.`;
    if (hit.person) return hit.person.kind === "crew" ? `A crew, ${hit.person.doing}` : `${hit.person.name}, ${hit.person.doing}`;
    if (hit.open) return `${hit.area.name}: open it`;
    if (hit.hall) return "The town hall. Councils, organisations and companies: work with us.";
    if (hit.cafe) return "The café. Buy us a coffee: it keeps this open.";
    if (hit.square) return "A square. Click for events and workshops.";
    if (hit.hub) return `${hit.hub.name}'s hub: the area's own ijs server, its tools and its crew. Reports are shared and planned here.`;
    if (hit.busy) return hit.rd ? "A raised crossing, redesigned because it kept breaking. Click for the open design." : `A busy crossing${hit.n ? `, fixed ${hit.n}×` : ""}. If it keeps breaking, it gets redesigned.`;
    if (hit.bench) return "A bench. Click for its open design.";
    if (hit.pb) return PB_WORDS[hit.pb.what];
    if (hit.link) return linkOpen(hit.link) ? `The ${KINDS[hit.link.kind].word} between ${nm(hit.link.a)} and ${nm(hit.link.b)}: ${STATE_WORD[stateOf(linkCond(hit.link))]}.` : `A ${KINDS[hit.link.kind].word} into the fog. Open a mapped place's card to send someone exploring.`;
    if (hit.fogged) return "In the fog: nobody has mapped this yet.";
    return "";
  }

  const pointers = new Map();
  let down = null, dragged = false, pinch = 0;
  function zoomAt(px, py, f) {
    const before = toWorld(px, py);
    cam.z = clamp(cam.z * f, vw <= 704 ? 0.05 : 0.08, 2.6);
    const after = toWorld(px, py);
    cam.x += before.x - after.x; cam.y += before.y - after.y; flight = null; lastInput = performance.now();
  }
  map.addEventListener("pointerdown", (e) => {
    map.setPointerCapture(e.pointerId); lastInput = performance.now();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { down = { x: e.clientX, y: e.clientY }; dragged = false; }
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  map.addEventListener("pointermove", (e) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) {
      const say = describe(whatIsAt(e.clientX, e.clientY));
      if (say) showTip(say, e.clientX, e.clientY); else hideTip();
      map.style.cursor = say ? "pointer" : "";
      return;
    }
    lastInput = performance.now();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch); pinch = d; dragged = true; return;
    }
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { dragged = true; map.classList.add("dragging"); hideTip(); }
    if (dragged) { cam.x -= (e.clientX - prev.x) / cam.z; cam.y -= (e.clientY - prev.y) / cam.z; flight = null; if (followId) stopFollow(); }
  });
  map.addEventListener("pointerup", (e) => {
    pointers.delete(e.pointerId); lastInput = performance.now();
    if (pointers.size < 2) pinch = 0;
    map.classList.remove("dragging");
    if (pointers.size || dragged || !down) return;
    down = null;
    closeForm();
    act(whatIsAt(e.clientX, e.clientY), e.clientX, e.clientY);
  });
  function act(hit, px, py) {
    if (hit.report) return follow(hit.report);
    if (hit.open) { openAreaCard(hit.area, true); if (level === "far") { const t = besideCard(hit.area.x, hit.area.y, fitZoom()); flyTo(t.x, t.y, fitZoom()); } return; }
    if (hit.hall) return showArticle("townhall");
    if (hit.cafe) return showArticle("support");
    if (hit.square) return showArticle("square");
    if (hit.bench) return showArticle("design-bench");
    if (hit.busy && hit.rd) return showArticle("design-crossing");
    if (hit.hub) return showArticle("how");
    if (hit.at) return openForm(px, py, hit.at, hit.area);
    const say = describe(hit);
    if (say) showTip(say, px, py, 2500);
  }
  map.addEventListener("pointercancel", (e) => { pointers.delete(e.pointerId); pinch = 0; map.classList.remove("dragging"); });
  map.addEventListener("wheel", (e) => { e.preventDefault(); closeForm(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  map.addEventListener("keydown", (e) => {
    const s = 70 / cam.z, moves = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] };
    if (moves[e.key]) { e.preventDefault(); cam.x += moves[e.key][0]; cam.y += moves[e.key][1]; flight = null; lastInput = performance.now(); }
    if (e.key === "+" || e.key === "=") zoomAt(vw / 2, vh / 2, 1.25);
    if (e.key === "-") zoomAt(vw / 2, vh / 2, 0.8);
    if (e.key === "Enter") act(whatIsAt(vw / 2, vh / 2), vw / 2, vh / 2);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!form.hidden) closeForm(); else if (!keyEl.hidden) toggleKey(false); else closeCard(); } });
  addEventListener("resize", () => { vw = innerWidth; vh = innerHeight; });

  /* ===================== 15. Running ===================== */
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
        if (r.fixed && performance.now() - r.fixed > 4000) { feed("That's the loop. Click anywhere in a mapped area to add your own report.", "brand"); stopFollow(); }
      }
    }
    driftHome(now); setLevel();
    if (!document.hidden) { movePeople(dt); moveReports(dt); }
    liveTraces(now); liveRings();
    place();
    requestAnimationFrame(frame);
  }

  // Start-up: the remembered map, its people, a few reports already on their way,
  // and on a return visit, one new place.
  svg.classList.add("z-mid", "m-walk");
  drawAll();
  for (const p of places) if (known.has(p.key)) populate(p);
  for (const st of [0, 1, 2]) { const r = somebodyNotices(); if (r) { r.stage = st; r.t = stageTime(r); paintReport(r); } }
  traces.forEach((t) => t.els.forEach((e) => e.remove())); traces.length = 0;      // no traces for the reports already under way
  fillKey(); showImpact(); showStats(); listIdeas();
  if (S.visits > 1 && S.grewAt < S.visits) {
    S.grewAt = S.visits;
    const next = places.filter((p) => !known.has(p.key) && linksOf(p).some((l) => known.has(other(l, p).key))).sort((p, q) => dist(p, CITY) - dist(q, CITY))[0];
    if (next) discover(next, `Welcome back. Since your last visit, someone mapped ${next.name}.`);
    else feed("Welcome back. Your whole region is mapped.", "brand");
  } else feed("This is the city. Zoom out to see the region, or open the key to read the map.", "brand");
  place();
  requestAnimationFrame(frame);
}
