/*
  Open Source Outside: the map, the tools and the charts.

  What this file does, in order:
  1. CITY: draw a town underneath everything. Each district gets its own
     street grid at its own angle and spacing (like real towns that grew
     in phases), plus an old centre with rings and spokes, a river and a
     few main roads.
  2. TOOLS: draw each tool's layer on top, from example data.
  3. REPEAT the whole drawing in every direction, so the map never ends.
  4. PINS and MOVING around (drag, scroll, arrow keys).
  5. OPENING a place: show its card and glide the map there.
  6. TRY IT: each control changes its tool's layer AND redraws its chart.
  7. CHARTS: small line and bar charts, with a tooltip on hover.
  8. ROADMAP: one lane per tool, drawn from the tools' own cards.
  9. LIGHT AND DARK: a switch, remembered between visits.

  Built into the browser: document, createElementNS, setAttribute,
  requestAnimationFrame, addEventListener, location.hash, matchMedia, Math.
  Every other name (W, add, city, PATCHES, drawNatureChart...) is ours.
  Everything is inside { } so our names can't clash with anything else.
*/
{
  const W = 2000, H = 1450;                     // map size in map units
  const NS = "http://www.w3.org/2000/svg";      // SVG elements need this "namespace"
  const svg = document.querySelector(".map-svg");
  const lessMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const wrap = (d, L) => ((((d + L / 2) % L) + L) % L) - L / 2;   // shortest way round
  const mod = (a, L) => ((a % L) + L) % L;

  // Make an SVG element with attributes inside a parent.
  function add(parent, tag, attrs) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    parent.append(el);
    return el;
  }

  // Repeatable random numbers: the same seed always gives the same town.
  function mulberry32(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // A soft, irregular round outline: points on a circle pushed in or out a
  // little, joined with smooth curves.
  function blob(cx, cy, r, wobble, seed) {
    const n = 10, pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, rr = r * (1 + wobble * Math.sin(seed * 3.1 + i * 2.3));
      pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    }
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    let d = "M" + mid(pts[n - 1], pts[0]).join(" ");
    for (let i = 0; i < n; i++) d += " Q" + pts[i].join(" ") + " " + mid(pts[i], pts[(i + 1) % n]).join(" ");
    return d + "Z";
  }

  // Everything goes into #world inside <defs> (a drawer of things that
  // aren't shown by themselves). Step 3 shows copies of it.
  const defs = add(svg, "defs", {});
  const world = add(defs, "g", { id: "world" });

  /* ---------- 1. The city ---------- */
  const rand = mulberry32(11);
  // [centre x, centre y, size, street angle (radians), block size]
  const DISTRICTS = [[1050, 420, 310, 0.18, 46], [650, 1150, 260, -0.35, 52], [1520, 700, 250, 0.6, 40],
                     [300, 1180, 210, 0.05, 58], [1700, 260, 230, -0.2, 50], [230, 820, 190, 0.9, 44],
                     [1300, 1190, 250, 1.2, 48], [520, 330, 240, -0.6, 54]];
  DISTRICTS.forEach(([cx, cy, r, angle, step], n) => {
    // The district's outline, used to cut its grid to shape.
    const clip = add(defs, "clipPath", { id: "district-" + n });
    add(clip, "path", { d: blob(cx, cy, r, 0.22, n + 3) });
    // Streets in the district's own direction: lines both ways, each one
    // shifted a little, and with some pieces left out (dead ends, parks).
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const at = (u, v) => `${(cx + u * cos - v * sin).toFixed(1)} ${(cy + u * sin + v * cos).toFixed(1)}`;
    let d = "";
    for (const across of [false, true]) {
      for (let a = -r * 1.3; a <= r * 1.3; a += step) {
        const off = a + (rand() - 0.5) * step * 0.3;
        for (let b = -r * 1.3; b < r * 1.3; b += step) {
          if (rand() < 0.12) continue;               // a missing piece of street
          d += across ? `M${at(off, b)}L${at(off, b + step)}` : `M${at(b, off)}L${at(b + step, off)}`;
        }
      }
    }
    add(world, "path", { d, class: "c-minor", "clip-path": `url(#district-${n})` });
  });

  // The old centre: rings and spokes, like a town that grew around a square.
  {
    const cx = 900, cy = 600;
    let d = "";
    for (const rr of [45, 95, 150]) {
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2, w = rr * (1 + 0.06 * Math.sin(i * 1.7 + rr));
        d += (i ? "L" : "M") + (cx + Math.cos(a) * w).toFixed(1) + " " + (cy + Math.sin(a) * w).toFixed(1);
      }
    }
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.2;
      d += `M${cx + Math.cos(a) * 45} ${cy + Math.sin(a) * 45}L${cx + Math.cos(a) * 230} ${cy + Math.sin(a) * 230}`;
    }
    add(world, "path", { d, class: "c-core" });
  }

  // The river. Whole waves fit exactly into W, so it meets itself at the edge.
  const riverY = (x) => 800 + 40 * Math.sin((x / W) * Math.PI * 4);
  {
    let d = "", top = "", bottom = "";
    for (let x = -20; x <= W + 20; x += 20) { d += (x === -20 ? "M" : "L") + x + " " + (riverY(x) - 34).toFixed(1); top += (x === -20 ? "M" : "L") + x + " " + (riverY(x) - 34).toFixed(1); }
    for (let x = W + 20; x >= -20; x -= 20) { d += "L" + x + " " + (riverY(x) + 34).toFixed(1); bottom += (x === W + 20 ? "M" : "L") + x + " " + (riverY(x) + 34).toFixed(1); }
    add(world, "path", { d: d + "Z", class: "c-water" });
    add(world, "path", { d: top, class: "c-bank" });
    add(world, "path", { d: bottom, class: "c-bank" });
  }

  // Main roads, drawn after the river so they cross it as bridges.
  for (const d of ["M0 640 C500 600 900 700 1300 660 S1800 620 2000 640",
                   "M60 0 C80 400 30 900 90 1450", "M900 0 C840 400 940 800 880 1450",
                   "M1800 0 C1750 500 1850 900 1790 1450", "M0 980 C600 1000 1300 960 2000 1000"])
    add(world, "path", { d, class: "c-major" });

  /* ---------- 2. The tools' layers ---------- */

  // Nature network: green spaces, and a link and a gap line for every pair.
  const PATCHES = [[230, 160, 70], [470, 110, 50], [420, 370, 60], [170, 480, 45], [700, 270, 40], [330, 640, 38], [640, 560, 42]];
  const pairs = [];
  for (let a = 0; a < PATCHES.length; a++) for (let b = a + 1; b < PATCHES.length; b++) {
    const [x1, y1, r1] = PATCHES[a], [x2, y2, r2] = PATCHES[b];
    const line = { x1, y1, x2, y2 };
    pairs.push({ a, b, gapLength: Math.hypot(x2 - x1, y2 - y1) - r1 - r2,
      link: add(world, "line", { ...line, class: "w-link" }), gap: add(world, "line", { ...line, class: "w-gap" }) });
  }
  PATCHES.forEach(([x, y, r], i) => add(world, "path", { d: blob(x, y, r, 0.15, i + 1), class: "w-patch" }));

  // Routes: a small street network, and what's on each street.
  const NODES = { a: [1080, 160], b: [1260, 140], c: [1440, 170], d: [1100, 320], e: [1270, 300], f: [1450, 330], g: [1120, 470], h: [1280, 460], i: [1430, 480] };
  const SEGS = [["a", "b", ""], ["b", "c", "rough"], ["a", "d", "curb"], ["b", "e", ""], ["c", "f", "steps"],
                ["d", "e", "rough"], ["e", "f", ""], ["d", "g", ""], ["e", "h", "curb"], ["f", "i", "rough"],
                ["g", "h", "curb"], ["h", "i", ""], ["a", "e", "steps"], ["e", "i", ""]];
  const segs = SEGS.map(([p, q, what]) => ({ what,
    el: add(world, "line", { x1: NODES[p][0], y1: NODES[p][1], x2: NODES[q][0], y2: NODES[q][1], class: "w-seg" }) }));
  for (const [x, y] of Object.values(NODES)) add(world, "circle", { cx: x, cy: y, r: 6, class: "w-node" });

  // Maintenance: things in public space. [x, y, condition 1 (bad) to 5 (good), use 1 (quiet) to 3 (busy)]
  const ASSETS = [[230, 1030, 2, 3], [300, 1100, 4, 2], [380, 1020, 1, 2], [460, 1090, 3, 3], [540, 1030, 2, 1],
                  [260, 1160, 1, 1], [420, 1160, 2, 3], [520, 1150, 4, 1], [610, 1100, 1, 3], [330, 960, 3, 1],
                  [480, 960, 2, 2], [600, 960, 3, 2]];
  const KIND = ["bench", "lamp", "path", "bin", "bench", "lamp", "path", "bin", "bench", "lamp", "path", "bin"];
  const assets = ASSETS.map(([x, y, cond, use], i) => ({ cond, use, kind: KIND[i], priority: (5 - cond) * use,
    el: add(world, "circle", { cx: x, cy: y, r: 6 + use * 3, class: "w-asset" }) }));

  // Street furniture: three bench designs, dotted because they're "later".
  for (const [x, y] of [[700, 1060], [790, 1110], [860, 1050]])
    add(world, "path", { d: `M${x - 26} ${y} H${x + 26} M${x - 26} ${y - 10} H${x + 26} M${x - 20} ${y} v14 M${x + 20} ${y} v14`, class: "w-bench" });

  // ijs: homes, and lines for what they share.
  const homes = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) homes.push({ x: 1460 + c * 60 + (r % 2) * 18, y: 890 + r * 62 + 60, row: r });
  const shares = [];
  homes.forEach((h, i) => homes.forEach((k, j) => {
    if (j > i && Math.hypot(h.x - k.x, h.y - k.y) <= 95)
      shares.push({ street: h.row === k.row, el: add(world, "line", { x1: h.x, y1: h.y, x2: k.x, y2: k.y, class: "w-share" }) });
  }));
  for (const h of homes) add(world, "rect", { x: h.x - 11, y: h.y - 11, width: 22, height: 22, rx: 3, class: "w-home" });

  /* ---------- 3. Repeat it in every direction ----------
     Nine live copies (<use>) in a 3 by 3 block always cover the screen. */
  const tiles = add(svg, "g", {});
  const copies = [];
  for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) copies.push({ dx, dy, el: add(tiles, "use", { href: "#world" }) });

  /* ---------- 4. Pins, camera and moving ---------- */
  const places = [...document.querySelectorAll(".place")];
  const pinBox = document.querySelector(".pins");
  const indexNav = document.querySelector(".index");
  const pins = {};
  for (const place of places) {
    const pin = document.createElement("button");
    pin.type = "button"; pin.className = "pin"; pin.dataset.layer = place.dataset.layer;
    pin.innerHTML = '<span class="pin-dot"></span><span class="pin-name"></span>';
    pin.querySelector(".pin-name").textContent = place.dataset.title;
    pin.addEventListener("click", () => go(place.id));
    pinBox.append(pin); pins[place.id] = pin;
    const item = document.createElement("button");
    item.type = "button"; item.textContent = place.dataset.title;
    item.dataset.place = place.id; item.dataset.layer = place.dataset.layer;
    item.addEventListener("click", () => go(place.id));
    indexNav.append(item);
  }

  const cam = { x: 900, y: 650 };               // the map spot in the middle of the screen
  let vw = innerWidth, vh = innerHeight, pending = false;
  function draw() {
    pending = false;
    const baseX = -mod(cam.x - vw / 2, W), baseY = -mod(cam.y - vh / 2, H);
    for (const c of copies) { c.el.setAttribute("x", baseX + c.dx * W); c.el.setAttribute("y", baseY + c.dy * H); }
    for (const place of places) {
      const sx = vw / 2 + wrap(+place.dataset.x - cam.x, W), sy = vh / 2 + wrap(+place.dataset.y - cam.y, H);
      pins[place.id].style.transform = `translate(${Math.round(sx - 12)}px, ${Math.round(sy - 16)}px)`;
    }
  }
  const requestDraw = () => { if (!pending) { pending = true; requestAnimationFrame(draw); } };
  addEventListener("resize", () => { vw = innerWidth; vh = innerHeight; requestDraw(); });

  const mapEl = document.querySelector(".map");
  const hint = document.querySelector(".hint");
  let drag = null, glide = null, vel = { x: 0, y: 0 };
  const moveBy = (dx, dy) => { cam.x = mod(cam.x + dx, W); cam.y = mod(cam.y + dy, H); hint.classList.add("gone"); requestDraw(); };
  mapEl.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".pin")) return;
    glide = null; drag = { x: e.clientX, y: e.clientY, t: performance.now() }; vel = { x: 0, y: 0 };
    mapEl.setPointerCapture(e.pointerId); mapEl.classList.add("dragging");
  });
  mapEl.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y, now = performance.now(), dt = Math.max(1, now - drag.t);
    vel = { x: dx / dt, y: dy / dt }; drag = { x: e.clientX, y: e.clientY, t: now };
    moveBy(-dx, -dy);
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null; mapEl.classList.remove("dragging");
    if (lessMotion()) return;
    let last = performance.now();                 // after letting go: slide on a bit, then stop
    const coast = (now) => {
      if (drag || glide) return;
      const dt = now - last; last = now;
      vel.x *= Math.pow(0.93, dt / 16); vel.y *= Math.pow(0.93, dt / 16);
      if (Math.abs(vel.x) + Math.abs(vel.y) < 0.02) return;
      moveBy(-vel.x * dt, -vel.y * dt); requestAnimationFrame(coast);
    };
    requestAnimationFrame(coast);
  };
  mapEl.addEventListener("pointerup", endDrag);
  mapEl.addEventListener("pointercancel", endDrag);
  mapEl.addEventListener("wheel", (e) => { e.preventDefault(); glide = null; moveBy(e.deltaX, e.deltaY); }, { passive: false });
  mapEl.addEventListener("keydown", (e) => {
    const s = e.shiftKey ? 200 : 60;
    const k = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
    if (k) { e.preventDefault(); glide = null; moveBy(...k); }
  });

  /* ---------- 5. Opening a place ---------- */
  const panel = document.querySelector(".panel");
  const nearby = document.querySelector(".nearby");
  const viewFor = (p) => (vw < 640 ? { x: +p.dataset.x, y: +p.dataset.y + vh * 0.26 } : { x: +p.dataset.x + Math.min(240, panel.offsetWidth / 2 + 20), y: +p.dataset.y });

  function flyTo(t) {
    const from = { ...cam }, dx = wrap(t.x - from.x, W), dy = wrap(t.y - from.y, H);
    if (lessMotion()) { cam.x = mod(t.x, W); cam.y = mod(t.y, H); requestDraw(); return; }
    const start = performance.now(), run = {};
    glide = run;
    const step = (now) => {
      if (glide !== run) return;
      const p = Math.min(1, (now - start) / 700), e = 1 - Math.pow(1 - p, 3);
      cam.x = mod(from.x + dx * e, W); cam.y = mod(from.y + dy * e, H); requestDraw();
      if (p < 1) requestAnimationFrame(step); else glide = null;
    };
    requestAnimationFrame(step);
  }

  function openPlace(id, fly) {
    const place = document.getElementById(id);
    if (!place || !place.classList.contains("place")) return;
    for (const p of places) p.hidden = p !== place;
    panel.hidden = false; panel.scrollTop = 0;
    // The browser scrolls to the element named in the address (#nature...),
    // which would cut off the card's top. Put it back after that has happened.
    requestAnimationFrame(() => { panel.scrollTop = 0; });
    setTimeout(() => { panel.scrollTop = 0; }, 50);
    panel.dataset.layer = place.dataset.layer;    // the panel takes on the tool's colour
    nearby.innerHTML = '<span class="nearby-label">Nearby</span>';
    for (const nid of (place.dataset.nearby || "").split(" ").filter(Boolean)) {
      const t = document.getElementById(nid); if (!t) continue;
      const b = document.createElement("button"); b.type = "button"; b.textContent = t.dataset.title;
      b.addEventListener("click", () => go(nid)); nearby.append(b);
    }
    for (const p of places) pins[p.id].setAttribute("aria-current", String(p === place));
    for (const b of indexNav.children) b.setAttribute("aria-current", String(b.dataset.place === id));
    if (fly) flyTo(viewFor(place));
  }
  function closePanel() {
    panel.hidden = true; hideTip();
    for (const p of places) pins[p.id].setAttribute("aria-current", "false");
    for (const b of indexNav.children) b.setAttribute("aria-current", "false");
    history.replaceState(null, "", location.pathname + location.search);
    mapEl.focus();
  }
  function go(id) { if (location.hash === "#" + id) openPlace(id, true); else location.hash = id; }
  addEventListener("hashchange", () => openPlace(location.hash.slice(1), true));
  document.querySelector(".close").addEventListener("click", closePanel);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) closePanel(); });

  /* ---------- 7. Chart helpers ---------- */
  const tip = document.querySelector(".tooltip");
  function showTip(text, x, y) { tip.textContent = text; tip.style.transform = `translate(${x + 12}px, ${y - 40}px)`; tip.classList.add("on"); }
  function hideTip() { tip.classList.remove("on"); }

  // A fresh SVG in a chart box. Charts are drawn in a 400-wide coordinate
  // system and scale to the panel's width.
  function chartSvg(name, height, label) {
    const box = document.querySelector(`[data-chart="${name}"]`);
    box.innerHTML = "";
    const s = add(box, "svg", { viewBox: `0 0 400 ${height}`, role: "img", "aria-label": label });
    return { box, s };
  }
  const text = (s, x, y, str, cls = "ch-text", anchor = "start") => { const t = add(s, "text", { x, y, class: cls, "text-anchor": anchor }); t.textContent = str; return t; };

  /* ---------- 6. Try it ---------- */
  const out = (name, str) => { document.querySelector(`[data-out="${name}"]`).textContent = str; };

  // Nature: green spaces count as linked when the open ground between them
  // is shorter than the travel range. "Almost" pairs are the gaps worth planting.
  function networkAt(range) {
    const group = PATCHES.map((_, i) => i);
    const find = (i) => (group[i] === i ? i : (group[i] = find(group[i])));
    for (const p of pairs) if (p.gapLength <= range) group[find(p.a)] = find(p.b);
    const sizes = {};
    PATCHES.forEach((_, i) => { const g = find(i); sizes[g] = (sizes[g] || 0) + 1; });
    return Math.max(...Object.values(sizes));
  }
  function updateNature() {
    const range = +document.getElementById("range").value;
    let gaps = 0;
    for (const p of pairs) {
      const linked = p.gapLength <= range, almost = !linked && p.gapLength <= range * 1.2;
      p.link.style.opacity = linked ? 1 : 0; p.gap.style.opacity = almost ? 1 : 0;
      if (almost) gaps++;
    }
    const biggest = networkAt(range);
    out("nature", `Range about ${range * 2} m: ${biggest} of ${PATCHES.length} green spaces form one network.` +
      (gaps ? ` ${gaps} red ${gaps === 1 ? "gap" : "gaps"} on the map: a little planting there would connect more.` : ""));
    drawNatureChart(range);
  }
  // Line chart: how big the network gets as the range grows. The dot is your setting.
  function drawNatureChart(current) {
    const { s } = chartSvg("nature", 170, "Line chart: green spaces in one network for each travel range");
    const xs = []; for (let r = 100; r <= 260; r += 10) xs.push(r);
    const X = (r) => 40 + ((r - 100) / 160) * 340, Y = (n) => 130 - ((n - 1) / 6) * 105;
    for (const n of [1, 4, 7]) { add(s, "line", { x1: 40, x2: 380, y1: Y(n), y2: Y(n), class: "ch-grid" }); text(s, 30, Y(n) + 4, n, "ch-text", "end"); }
    add(s, "line", { x1: 40, x2: 380, y1: 130, y2: 130, class: "ch-axis" });
    text(s, 40, 150, "200 m"); text(s, 380, 150, "520 m", "ch-text", "end"); text(s, 210, 150, "Travel range", "ch-text", "middle");
    text(s, 40, 12, "Green spaces in one network");
    add(s, "path", { d: xs.map((r, i) => (i ? "L" : "M") + X(r) + " " + Y(networkAt(r))).join(""), class: "ch-line" });
    add(s, "circle", { cx: X(current), cy: Y(networkAt(current)), r: 5, class: "ch-dot" });
    // Hover: a vertical line and a tooltip at the nearest range.
    const cross = add(s, "line", { y1: 20, y2: 130, class: "ch-cross", opacity: 0 });
    const hit = add(s, "rect", { x: 30, y: 15, width: 360, height: 120, class: "ch-hit" });
    hit.addEventListener("pointermove", (e) => {
      const b = s.getBoundingClientRect(), u = ((e.clientX - b.left) / b.width) * 400;
      const r = Math.max(100, Math.min(260, Math.round(((u - 40) / 340) * 16) * 10 + 100));
      cross.setAttribute("x1", X(r)); cross.setAttribute("x2", X(r)); cross.setAttribute("opacity", 1);
      showTip(`${r * 2} m: ${networkAt(r)} of ${PATCHES.length} in one network`, e.clientX, e.clientY);
    });
    hit.addEventListener("pointerleave", () => { cross.setAttribute("opacity", 0); hideTip(); });
  }

  // Routes: which streets work for the chosen way of moving.
  const BAD = { walk: [], wheel: ["curb", "steps"], skate: ["rough", "steps"] };
  const NAMES = { curb: "high curbs", steps: "steps", rough: "rough paving" };
  const MODES = [["walk", "Walking"], ["wheel", "Wheelchair"], ["skate", "Skateboard"]];
  const usable = (mode) => segs.filter((s) => !BAD[mode].includes(s.what)).length;
  function updateRoutes(mode) {
    const counts = {};
    for (const s of segs) { const bad = BAD[mode].includes(s.what); s.el.classList.toggle("bad", bad); if (bad) counts[s.what] = (counts[s.what] || 0) + 1; }
    const blocked = segs.length - usable(mode);
    out("routes", blocked
      ? `${blocked} of ${segs.length} streets don't work here, because of ` + Object.entries(counts).map(([k, n]) => `${n} ${NAMES[k]}`).join(" and ") + ". They show in red on the map."
      : `All ${segs.length} streets work on foot.`);
    drawRoutesChart(mode);
  }
  // Bar chart: share of streets that work, for each way of moving.
  function drawRoutesChart(current) {
    const { s } = chartSvg("routes", 120, "Bar chart: share of streets that work for walking, wheelchair and skateboard");
    text(s, 0, 12, "Streets that work");
    MODES.forEach(([m, label], i) => {
      const pct = Math.round((usable(m) / segs.length) * 100), y = 26 + i * 30, w = (pct / 100) * 250;
      text(s, 0, y + 15, label, m === current ? "ch-strong" : "ch-text");
      add(s, "rect", { x: 100, y, width: 250, height: 20, rx: 4, class: "ch-grid", fill: "none" });
      const bar = add(s, "rect", { x: 100, y, width: Math.max(4, w), height: 20, rx: 4, class: "ch-bar", opacity: m === current ? 1 : 0.45 });
      text(s, 400, y + 15, pct + "%", m === current ? "ch-strong" : "ch-text", "end");
      bar.addEventListener("pointermove", (e) => showTip(`${label}: ${usable(m)} of ${segs.length} streets`, e.clientX, e.clientY));
      bar.addEventListener("pointerleave", hideTip);
    });
  }

  // Maintenance: fix the most urgent things first, as far as the budget goes.
  const ranked = [...assets].sort((a, b) => b.priority - a.priority);
  function updateCare() {
    const budget = +document.getElementById("budget").value;
    ranked.forEach((a, i) => { a.el.classList.toggle("fixed", i < budget); a.el.classList.toggle("waiting", i >= budget); });
    out("care", budget
      ? `${budget} ${budget === 1 ? "repair" : "repairs"}: the busiest things in the worst state go first. ${assets.length - budget} still waiting. Bigger circles on the map get more use.`
      : `No budget: all ${assets.length} things keep wearing out.`);
    drawCareChart(budget);
  }
  // Bar chart: every item's urgency, most urgent first, coloured by fixed or waiting.
  function drawCareChart(budget) {
    const { box, s } = chartSvg("care", 150, "Bar chart: urgency of each item, most urgent first, fixed or still waiting");
    text(s, 0, 12, "Urgency of each item (condition × use)");
    const bw = 26, gap = 4, base = 120, top = 25, max = 12;
    ranked.forEach((a, i) => {
      const h = Math.max(3, (a.priority / max) * (base - top)), x = 10 + i * (bw + gap);
      const bar = add(s, "rect", { x, y: base - h, width: bw, height: h, rx: 4, class: "ch-bar " + (i < budget ? "fixed" : "waiting") });
      bar.addEventListener("pointermove", (e) => showTip(`A ${a.kind}: condition ${a.cond} of 5, ${["quiet", "normal", "busy"][a.use - 1]} use. ${i < budget ? "Fixed this year." : "Still waiting."}`, e.clientX, e.clientY));
      bar.addEventListener("pointerleave", hideTip);
    });
    add(s, "line", { x1: 0, x2: 370, y1: base, y2: base, class: "ch-axis" });
    if (budget > 0 && budget < ranked.length) {
      const x = 10 + budget * (bw + gap) - gap / 2;
      add(s, "line", { x1: x, x2: x, y1: top - 5, y2: base + 6, class: "ch-cross" });
      text(s, x + 4, base + 20, "Budget ends here");
    }
    const key = document.createElement("div");
    key.className = "ch-key";
    key.innerHTML = '<span style="--k: var(--chart-fixed)">Fixed this year</span><span style="--k: var(--chart-waiting)">Still waiting</span>';
    box.append(key);
  }

  // ijs: who your home shares with. The chart is one big number.
  function updateIjs(level) {
    let shown = 0;
    for (const s of shares) {
      const on = level === 2 || (level === 1 && s.street);
      s.el.style.opacity = on ? 0.8 : 0; if (on) shown++;
    }
    out("ijs", ["Everything stays inside each home.",
                "Homes on the same street share what they choose, like a broken lamp or a good shortcut.",
                "The whole neighbourhood shares what it chooses. Still on its own servers, not a big platform."][level]);
    const box = document.querySelector('[data-chart="ijs"]');
    box.innerHTML = `<div class="stat"><b>${shown}</b><span>of ${shares.length} possible connections open, and every one chosen by the homes themselves</span></div>`;
  }

  /* ---------- 8. Roadmap: one lane per tool ----------
     Read from each tool's own Now / Next / Later list, so the roadmap can
     never disagree with the tool cards. */
  function drawRoadmap() {
    const tools = places.filter((p) => p.dataset.layer !== "brand" && p.querySelector(".road"));
    const rowH = 46, { s } = chartSvg("roadmap", 30 + tools.length * rowH, "Roadmap: for each tool, what works now, what is next and what is later");
    const cols = { Now: 140, Next: 230, Later: 320 }, style = { Now: "", Next: "12 7", Later: "1 9" };
    for (const [k, x] of Object.entries(cols)) text(s, x + 35, 14, k, "ch-strong", "middle");
    tools.forEach((p, i) => {
      const y = 40 + i * rowH;
      text(s, 0, y + 4, p.dataset.title, "ch-strong");
      for (const row of p.querySelectorAll(".road div")) {
        const k = row.querySelector("dt").textContent.trim(), x = cols[k];
        if (x === undefined) continue;
        // The "Now" column uses the tool's own status: only a tool that works today gets a solid line.
        const dash = k === "Now" ? { now: "", next: style.Next, later: style.Later }[p.dataset.status] : style[k];
        const line = add(s, "line", { x1: x, x2: x + 70, y1: y, y2: y, "stroke-width": 6, "stroke-linecap": "round", "stroke-dasharray": dash });
        line.style.stroke = `var(--${p.dataset.layer})`;   // a CSS variable, so it follows light and dark mode
        const hit = add(s, "rect", { x: x - 4, y: y - 14, width: 78, height: 28, class: "ch-hit" });
        const say = `${p.dataset.title}, ${k.toLowerCase()}: ${row.querySelector("dd").textContent.trim()}`;
        hit.addEventListener("pointermove", (e) => showTip(say, e.clientX, e.clientY));
        hit.addEventListener("pointerleave", hideTip);
        hit.addEventListener("click", () => go(p.id));
      }
    });
  }

  // Wire up the controls.
  document.getElementById("range").addEventListener("input", updateNature);
  document.getElementById("budget").addEventListener("input", updateCare);
  const choose = (attr, fn) => {
    const buttons = document.querySelectorAll(`[${attr}]`);
    buttons.forEach((b) => b.addEventListener("click", () => { buttons.forEach((o) => o.setAttribute("aria-pressed", String(o === b))); fn(b.getAttribute(attr)); }));
  };
  choose("data-mode", updateRoutes);
  choose("data-share", (v) => updateIjs(+v));
  panel.addEventListener("scroll", hideTip);

  /* ---------- Light and dark ----------
     Default: whatever the visitor's system uses. The button overrides it
     by setting data-theme="light" or "dark" on <html>; style.css does the rest.
     The choice is remembered in localStorage (wrapped in try, because some
     browsers block storage). */
  const root = document.documentElement;
  const themeBtn = document.querySelector(".theme");
  const systemLight = matchMedia("(prefers-color-scheme: light)");
  const currentTheme = () => root.dataset.theme || (systemLight.matches ? "light" : "dark");
  const labelTheme = () => {
    const light = currentTheme() === "light";
    themeBtn.textContent = light ? "Dark mode" : "Light mode";       // names what pressing it will do
    themeBtn.setAttribute("aria-pressed", String(light));
  };
  try { const saved = localStorage.getItem("oso-theme"); if (saved) root.dataset.theme = saved; } catch { /* no storage: follow the system */ }
  themeBtn.addEventListener("click", () => {
    root.dataset.theme = currentTheme() === "light" ? "dark" : "light";
    try { localStorage.setItem("oso-theme", root.dataset.theme); } catch { /* not saved, fine */ }
    labelTheme();
  });
  systemLight.addEventListener("change", labelTheme);
  labelTheme();

  /* ---------- Start ---------- */
  updateNature(); updateRoutes("walk"); updateCare(); updateIjs(1); drawRoadmap();
  const first = document.getElementById(location.hash.slice(1))?.classList.contains("place") ? location.hash.slice(1) : "start";
  openPlace(first, false);
  const v = viewFor(document.getElementById(first));
  cam.x = mod(v.x, W); cam.y = mod(v.y, H);
  requestDraw();
}
