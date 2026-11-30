/*
  obstacles.js: everything you can skate. One system for all of it: the spots in the city,
  the ones generated along roads and in skate parks, and the ones you build yourself.

  An obstacle is { type, x, z, angle, y, ... }. In its OWN directions it's simple: it is
  `w` wide (across, local x) and `l` long (local z), and ramps always rise towards local +z.
  `angle` turns it in the world, the same way three.js turns things (rotation.y).

  Two things an obstacle can do:
    surface   raise the ground under you (kicker, quarter pipe, fun box, ledge)
    grind     give you a line to lock onto (rail, ledge)
  `lip` = how hard you're launched when you leave its top edge (times your speed).

  Obstacles are kept per chunk (key "cx,cz" of where they stand), so finding the ones near you
  means looking in 9 small lists, not all of them.
*/

import * as THREE from "../vendor/three.module.js";
import { part, BOX } from "./shapes.js";

export const TYPES = {
  kicker:  { name: "Kicker",       w: 2.2, l: 2.6, h: 0.9, lip: 0.45, logs: 3 },
  quarter: { name: "Quarter pipe", w: 4,   l: 2.4, h: 1.8, lip: 0.8,  logs: 6 },
  funbox:  { name: "Fun box",      w: 2.4, l: 6,   h: 0.6, lip: 0.25, logs: 5 },
  ledge:   { name: "Ledge",        w: 0.8, l: 4,   h: 0.5, lip: 0,    logs: 2 },
  rail:    { name: "Rail",         w: 0.2, l: 5,   h: 0.8, lip: 0,    logs: 2 },
};

const CHUNK = 32;
const byChunk = new Map();   // "cx,cz" → [obstacles]

function chunkKey(x, z) { return Math.floor(x / CHUNK) + "," + Math.floor(z / CHUNK); }

// Make an obstacle record (no 3D shape yet). `size` scales length, e.g. a longer rail.
export function makeObstacle(type, x, z, angle, y, opts) {
  const t = TYPES[type];
  const o = Object.assign({ type: type, x: x, z: z, angle: angle, y: y, w: t.w, l: t.l, h: t.h, lip: t.lip, owner: "chunk", built: false }, opts || {});
  o.cos = Math.cos(angle);
  o.sin = Math.sin(angle);
  // Grind line: along the obstacle's middle, at its top. Ends in world coordinates.
  if (type === "rail" || type === "ledge") {
    const half = o.l / 2;
    o.grind = { ax: x - o.sin * half, az: z - o.cos * half, bx: x + o.sin * half, bz: z + o.cos * half, top: y + o.h + 0.05 };
  }
  return o;
}

export function addObstacle(o, parent) {
  const key = chunkKey(o.x, o.z);
  if (!byChunk.has(key)) byChunk.set(key, []);
  byChunk.get(key).push(o);
  o.group = buildMesh(o);
  (parent || o.scene).add(o.group);
  o.parent = parent || o.scene;
  return o;
}

export function removeObstacle(o) {
  const list = byChunk.get(chunkKey(o.x, o.z));
  if (list) list.splice(list.indexOf(o), 1);
  if (o.group && o.group.parent) o.group.parent.remove(o.group);
}

// When a chunk goes away, so do the obstacles it made (yours and the city's stay).
export function removeChunkObstacles(chunkGroup) {
  byChunk.forEach(function (list) {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].parent === chunkGroup) list.splice(i, 1);
  });
}

export function obstaclesNear(x, z) {
  const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
  const out = [];
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const list = byChunk.get((cx + dx) + "," + (cz + dz));
      if (list) out.push.apply(out, list);
    }
  }
  return out;
}

// (x, z) in the obstacle's own directions: lx across, lz along.
function toLocal(o, x, z) {
  const dx = x - o.x, dz = z - o.z;
  return { lx: dx * o.cos - dz * o.sin, lz: dx * o.sin + dz * o.cos };
}

// How high the obstacle lifts you at (x, z), above its base. 0 when you're not on it.
export function surfaceOf(o, x, z) {
  if (o.type === "rail") return 0;
  const p = toLocal(o, x, z);
  if (Math.abs(p.lx) > o.w / 2 || Math.abs(p.lz) > o.l / 2) return 0;
  const t = (p.lz + o.l / 2) / o.l;   // 0 at the low end, 1 at the high end
  if (o.type === "kicker") return o.h * t;
  if (o.type === "quarter") return o.h * (1 - Math.sqrt(Math.max(0, 1 - t * t)));   // a quarter circle: steeper towards the top
  if (o.type === "funbox") {
    const ramp = 1.6;
    const along = p.lz + o.l / 2;
    if (along < ramp) return o.h * along / ramp;
    if (along > o.l - ramp) return o.h * (o.l - along) / ramp;
    return o.h;
  }
  if (o.type === "ledge") return o.h;
  return 0;
}

// The highest obstacle surface at (x, z): { y (world height of the top), o (which one) }, or null.
export function obstacleSurface(x, z) {
  let best = null;
  obstaclesNear(x, z).forEach(function (o) {
    const s = surfaceOf(o, x, z);
    if (s > 0 && (!best || o.y + s > best.y)) best = { y: o.y + s, o: o };
  });
  return best;
}

// Is (x, z) at the top end of a quarter pipe (where it sends you up into the air)?
export function atQuarterTop(o, x, z) {
  return o.type === "quarter" && toLocal(o, x, z).lz > o.l / 2 - 0.35;
}


/* ===== The 3D shapes =====
   Ramps are a side profile (a flat shape) pushed out across the width ("extruded").
   The profile is drawn with x = along the ramp, y = up; then turned so "along" is local z. */
function profileMesh(points, width, colour) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  points.slice(1).forEach(function (p) { shape.lineTo(p[0], p[1]); });
  const g = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false })
    .translate(0, 0, -width / 2)
    .rotateY(-Math.PI / 2);   // profile x (along) → local z
  return part(g, colour, 0, 0, 0);
}

function buildMesh(o) {
  const g = new THREE.Group();
  const wood = o.built;
  const colour = wood ? "#b08a5a" : "#a09ca8";
  const L = o.l / 2;
  if (o.type === "kicker") {
    g.add(profileMesh([[-L, 0], [L, 0], [L, o.h]], o.w, colour));
  } else if (o.type === "quarter") {
    const pts = [[-L, 0]];
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      pts.push([-L + t * o.l, o.h * (1 - Math.sqrt(1 - t * t))]);
    }
    pts.push([L + 0.6, o.h], [L + 0.6, 0]);   // a deck on top, to stand on
    g.add(profileMesh(pts, o.w, colour));
    g.add(part(BOX(o.w, 0.08, 0.08), "#d0d4dc", 0, o.h, L));   // the metal edge ("coping")
  } else if (o.type === "funbox") {
    g.add(profileMesh([[-L, 0], [-L + 1.6, o.h], [L - 1.6, o.h], [L, 0]], o.w, colour));
  } else if (o.type === "ledge") {
    g.add(part(BOX(o.w, o.h, o.l), colour, 0, o.h / 2, 0));
    g.add(part(BOX(0.06, 0.06, o.l), "#d0d4dc", o.w / 2, o.h, 0));
  } else if (o.type === "rail") {
    g.add(part(BOX(0.1, 0.1, o.l), wood ? "#8a6a4a" : "#d0d4dc", 0, o.h, 0));
    [-L + 0.3, 0, L - 0.3].forEach(function (z) { g.add(part(BOX(0.08, o.h, 0.08), "#6a6e78", 0, o.h / 2, z)); });
  }
  g.position.set(o.x, o.y, o.z);
  g.rotation.y = o.angle;
  if (o.built) g.traverse(function (m) { m.userData.thing = { kind: "built", id: o.id }; });
  return g;
}

// A see-through copy of an obstacle, for placing it in build mode.
export function ghostMesh(type) {
  const o = makeObstacle(type, 0, 0, 0, 0, { built: true });
  const g = buildMesh(o);
  g.traverse(function (m) {
    if (m.material) { m.material = m.material.clone(); m.material.transparent = true; m.material.opacity = 0.5; }
    m.castShadow = false;
  });
  return g;
}
