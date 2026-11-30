/*
  game.js: the 5-minute version.

  You start in a small town at the edge of nature. The land goes on forever in every direction:
  it's made by code as you walk. Out there are worn things (potholes, benches, trail posts).
  Fix them, put them on your map, and save the map as your own file. Back in town, one of
  our crew keeps fixing things, because that's the job.

  Order of this file, from the ground up:
    1. Land: turning numbers into hills, water and a road.
    2. Things: trees, benches, potholes, people, built from simple shapes.
    3. Chunks: the land in 32 × 32 squares, made as you come near and removed behind you.
    4. The town and the crew member.
    5. You: walking, skating, the camera.
    6. Fixing and mapping, and saving your progress.
    7. The map screen.
    8. Screens and buttons: start, dialog, toast.
    9. Input: clicking, dragging, keys.
   10. Day and night.
   11. The game loop.

  THREE.something is the three.js library (Scene, Mesh, BoxGeometry, ...). Built into the browser:
  document, window, localStorage, requestAnimationFrame, Math, Blob, URL. Everything else is ours.
*/

import * as THREE from "./vendor/three.module.js";


/* ===== 1. LAND =====
   The height of the ground at any (x, z) comes from "noise": a formula that gives smooth,
   random-looking hills, but always the same hills for the same place. That's what makes an
   endless world possible: nothing is stored, every spot can be worked out when needed.

   SEED picks which world you get. Change it and the whole landscape changes. */
const SEED = 2026;
const WATER_LEVEL = 0;
const ROAD_HALF_WIDTH = 2.2;
const TOWN = { x: 0, z: -14, radius: 20, height: 1.2 };

// A number between 0 and 1 for every whole-number grid point. Same input, same output, always.
function hash(x, z) {
  let h = (x * 374761393 + z * 668265263 + SEED * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Value noise: take the random numbers at the four grid points around (x, z) and blend
// between them smoothly. The result: gentle bumps about one grid square wide.
function noise(x, z) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const u = smoothstep01(x - xi);
  const v = smoothstep01(z - zi);
  const a = hash(xi, zi);
  const b = hash(xi + 1, zi);
  const c = hash(xi, zi + 1);
  const d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// Layer four sizes of bumps on top of each other (big hills, smaller ones, smaller still).
// Each layer is half as tall and twice as fine. This is what makes land look natural.
function layeredNoise(x, z) {
  let total = 0;
  let size = 1;
  let weight = 1;
  let weights = 0;
  for (let i = 0; i < 4; i++) {
    total += noise(x * size, z * size) * weight;
    weights += weight;
    weight *= 0.5;
    size *= 2;
  }
  return total / weights;
}

function smoothstep01(t) { return t * t * (3 - 2 * t); }
function smoothstep(edge0, edge1, x) { return smoothstep01(Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))); }
function mix(a, b, t) { return a + (b - a) * t; }

// The land as nature made it: roughly from 10 below the water to 12 above.
function naturalHeight(x, z) {
  return (layeredNoise(x * 0.018 + 100, z * 0.018 + 100) - 0.45) * 22;
}

// Mountains. A very slow noise decides WHERE mountain ranges are (the "mask", 0 = none, 1 = full
// mountains). A faster, rougher noise decides the peaks inside them. Outside the mask the land is
// exactly as before, so most of the world stays gentle.
function mountainMask(x, z) {
  return smoothstep(0.55, 0.72, noise(x * 0.004 + 50, z * 0.004 + 50));
}

// The land as nature made it, mountains included. No roads, no town yet.
function landHeight(x, z) {
  const m = mountainMask(x, z);
  const peaks = m > 0 ? layeredNoise(x * 0.035 + 20, z * 0.035 + 20) * 38 * m : 0;
  return naturalHeight(x, z) + peaks;
}

// How high a road WANTS to be at (x, z): a calm version of the land. It only uses the slow
// noise (half as tall) and a gentle rise for the mountain mask, never the sharp peaks. So in
// the mountains a road sits in a cutting (a pass), and it never goes under water (a bridge).
function roadLevel(x, z) {
  let h = naturalHeight(x, z) * 0.5 + 1 + mountainMask(x, z) * 9;
  h = Math.max(WATER_LEVEL + 0.9, h);
  const toTown = Math.hypot(x - TOWN.x, z - TOWN.z);
  return mix(TOWN.height, h, smoothstep(20, 45, toTown));   // flat in town
}

/* --- The road network ---
   The world is split into road cells of CELL × CELL. Cell (0, 0) is centred on the town.
   Every cell has 4 edges, and each edge is SHARED with the neighbouring cell. Whether a road
   crosses an edge, where along the edge, and how high, is worked out from the edge's own
   position only. So both cells always get the same answer, whichever is built first: roads
   never stop at a border. Inside a cell, each road edge gets a curved piece to the cell's middle.

   Main roads: every MAIN_EVERY-th row and column of edges always has a road, so there is
   always a road that goes on forever. Other edges are a coin flip (side roads), and side roads
   are left out where they'd start in water or in the mountains. */
const CELL = 32;
const MAIN_EVERY = 4;
const SIDE_CHANCE = 0.4;
const OX = TOWN.x - CELL / 2;   // where cell (0, 0) starts, so its middle is the town
const OZ = TOWN.z - CELL / 2;

function mod(a, n) { return ((a % n) + n) % n; }   // % that stays positive for negative numbers

// The edge on the west side of cell (i, j), shared with cell (i - 1, j). Roads crossing it run east–west.
function edgeWest(i, j) {
  const main = mod(j, MAIN_EVERY) === 0;
  const town = j === 0 && (i === 0 || i === 1);
  const t = town ? 0.5 : 0.3 + 0.4 * hash(i * 7 + 1, j * 13 + 5);   // where along the edge
  return makeEdge(OX + i * CELL, OZ + (j + t) * CELL, main, hash(i * 3 + 11, j * 5 + 17));
}

// The edge on the north side of cell (i, j), shared with cell (i, j - 1). Roads crossing it run north–south.
function edgeNorth(i, j) {
  const main = mod(i, MAIN_EVERY) === 0;
  const town = i === 0 && (j === 0 || j === 1);
  const t = town ? 0.5 : 0.3 + 0.4 * hash(i * 11 + 3, j * 7 + 9);
  return makeEdge(OX + (i + t) * CELL, OZ + j * CELL, main, hash(i * 5 + 23, j * 3 + 29));
}

function makeEdge(x, z, main, coin) {
  let on = main || coin < SIDE_CHANCE;
  if (!main && (landHeight(x, z) < WATER_LEVEL + 0.3 || mountainMask(x, z) > 0.3)) on = false;
  return on ? { x: x, z: z, h: roadLevel(x, z), main: main } : null;
}

// A cell's road pieces. Pure calculation, but kept in a Map because heightAt asks a lot.
const cellCache = new Map();
function roadCell(i, j) {
  const key = i + "," + j;
  if (cellCache.has(key)) return cellCache.get(key);
  if (cellCache.size > 3000) cellCache.clear();

  const town = i === 0 && j === 0;
  const cx = OX + (i + 0.5) * CELL + (town ? 0 : (hash(i * 17, j * 19) - 0.5) * 10);
  const cz = OZ + (j + 0.5) * CELL + (town ? 0 : (hash(i * 23, j * 29) - 0.5) * 10);
  const centre = { x: cx, z: cz, h: roadLevel(cx, cz) };

  // Each edge with the direction pointing INTO this cell, so the piece leaves the edge straight.
  const sides = [
    { edge: edgeWest(i, j), ix: 1, iz: 0 },
    { edge: edgeWest(i + 1, j), ix: -1, iz: 0 },
    { edge: edgeNorth(i, j), ix: 0, iz: 1 },
    { edge: edgeNorth(i, j + 1), ix: 0, iz: -1 },
  ];
  const pieces = [];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  sides.forEach(function (s) {
    const e = s.edge;
    if (!e) return;
    // A curve from the edge to the middle (a quadratic Bézier: start, a pull point, end).
    // The pull point lies straight in from the edge, so the road crosses the border at a right
    // angle on both sides, and the two cells' pieces join without a kink.
    const px = e.x + s.ix * 10;
    const pz = e.z + s.iz * 10;
    const points = [];
    for (let k = 0; k <= 12; k++) {
      const t = k / 12;
      const a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
      const x = a * e.x + b * px + c * cx;
      const z = a * e.z + b * pz + c * cz;
      points.push({ x: x, z: z, h: mix(e.h, centre.h, smoothstep01(t)) });
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    pieces.push({ points: points, main: e.main });
  });
  const cell = { i: i, j: j, centre: centre, pieces: pieces, minX: minX, maxX: maxX, minZ: minZ, maxZ: maxZ };
  cellCache.set(key, cell);
  return cell;
}

// The nearest road to (x, z): how far away it is, and how high the road is there.
function roadQuery(x, z) {
  const ci = Math.floor((x - OX) / CELL);
  const cj = Math.floor((z - OZ) / CELL);
  let best = { dist: Infinity, h: 0, main: false };
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const cell = roadCell(ci + di, cj + dj);
      // Skip cells whose roads are nowhere near (checks a box around all their pieces).
      if (x < cell.minX - 9 || x > cell.maxX + 9 || z < cell.minZ - 9 || z > cell.maxZ + 9) continue;
      cell.pieces.forEach(function (piece) {
        const p = piece.points;
        for (let k = 0; k < p.length - 1; k++) {
          // Distance from the point to the segment p[k] → p[k+1].
          const sx = p[k + 1].x - p[k].x, sz = p[k + 1].z - p[k].z;
          const len2 = sx * sx + sz * sz || 1;
          const t = Math.min(1, Math.max(0, ((x - p[k].x) * sx + (z - p[k].z) * sz) / len2));
          const d = Math.hypot(x - (p[k].x + sx * t), z - (p[k].z + sz * t));
          if (d < best.dist) best = { dist: d, h: mix(p[k].h, p[k + 1].h, t), main: piece.main };
        }
      });
    }
  }
  return best;
}

// The real ground height: the land, flattened where the town is, and pulled to the road next to
// roads (cuttings through hills, embankments in dips). Over water the land is left alone, and
// the road stays up on its own: a bridge.
function heightAt(x, z) {
  let h = landHeight(x, z);
  const toTown = Math.hypot(x - TOWN.x, z - TOWN.z);
  h = mix(TOWN.height, h, smoothstep(TOWN.radius, TOWN.radius + 14, toTown));
  const road = roadQuery(x, z);
  if (road.dist < ROAD_HALF_WIDTH + 6 && h > WATER_LEVEL - 0.5) {
    h = mix(road.h, h, smoothstep(ROAD_HALF_WIDTH, ROAD_HALF_WIDTH + 6, road.dist));
  }
  return h;
}

function onRoad(x, z) { return roadQuery(x, z).dist < ROAD_HALF_WIDTH; }

// Where your feet go: on the road surface if you're on a road (also on bridges), else the ground.
function standHeight(x, z) {
  const road = roadQuery(x, z);
  return road.dist < ROAD_HALF_WIDTH ? road.h + 0.08 : heightAt(x, z);
}


/* ===== 2. THINGS =====
   Every object is built from boxes, cylinders and cones with flat colours and "flat shading"
   (each face one shade), which gives the low-poly look of the old 3D games.
   Materials are shared: one per colour, made the first time a colour is used. */
const materials = new Map();
function paint(colour) {
  if (!materials.has(colour)) {
    materials.set(colour, new THREE.MeshLambertMaterial({ color: colour, flatShading: true }));
  }
  return materials.get(colour);
}

// One mesh from a shape, a colour and a position. Shadows on: it casts them and receives them.
function part(geometry, colour, x, y, z) {
  const mesh = new THREE.Mesh(geometry, paint(colour));
  mesh.position.set(x || 0, y || 0, z || 0);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

const BOX = function (w, h, d) { return new THREE.BoxGeometry(w, h, d); };

/* --- A person: legs, body, arms, head, cap. Used for you and for the crew. ---
   Returns the group plus the parts that move (legs and arms), so walking can swing them. */
function buildPerson(look) {
  const person = new THREE.Group();
  const legL = part(BOX(0.22, 0.7, 0.24), look.legs, -0.14, 0.35, 0);
  const legR = part(BOX(0.22, 0.7, 0.24), look.legs, 0.14, 0.35, 0);
  const body = part(BOX(0.62, 0.72, 0.36), look.body, 0, 1.06, 0);
  const armL = part(BOX(0.16, 0.62, 0.18), look.body, -0.41, 1.08, 0);
  const armR = part(BOX(0.16, 0.62, 0.18), look.body, 0.41, 1.08, 0);
  const head = part(BOX(0.42, 0.42, 0.42), "#e0b48c", 0, 1.64, 0);
  const cap = part(BOX(0.46, 0.14, 0.46), look.cap, 0, 1.9, 0);
  const brim = part(BOX(0.46, 0.05, 0.22), look.cap, 0, 1.85, 0.3);
  // Arms and legs swing from the top, not from their middle: move each one's pivot up.
  [legL, legR, armL, armR].forEach(function (limb) {
    limb.geometry.translate(0, -limb.geometry.parameters.height / 2, 0);
    limb.position.y += limb.geometry.parameters.height / 2;
  });
  person.add(legL, legR, body, armL, armR, head, cap, brim);
  return { group: person, legL: legL, legR: legR, armL: armL, armR: armR };
}

// The skateboard: a deck and four wheels.
function buildBoard() {
  const board = new THREE.Group();
  board.add(part(BOX(0.5, 0.06, 1.3), "#b893f3", 0, 0.14, 0));
  [[-0.18, 0.45], [0.18, 0.45], [-0.18, -0.45], [0.18, -0.45]].forEach(function (w) {
    board.add(part(new THREE.CylinderGeometry(0.07, 0.07, 0.08, 6), "#f5dd86", w[0], 0.07, w[1]).rotateZ(Math.PI / 2));
  });
  return board;
}

/* --- Worn things you can fix. Each builder makes the worn version or the fixed version. --- */
const ITEM_INFO = {
  pothole: {
    name: "Pothole",
    worn: "A pothole in the road. Bikes and boards hate these.",
    fixed: "Patched. Smooth again.",
  },
  bench: {
    name: "Bench",
    worn: "A bench with a broken leg. Nobody's sat here in a while.",
    fixed: "Fixed. Somewhere to sit and look at the view.",
  },
  post: {
    name: "Trail post",
    worn: "A trail post, leaning over. Hard to tell which way the path goes.",
    fixed: "Upright again. The path is easy to follow.",
  },
};

function buildItem(type, worn) {
  const g = new THREE.Group();
  if (type === "pothole") {
    if (worn) {
      g.add(part(new THREE.CylinderGeometry(0.9, 0.8, 0.06, 7), "#140f1e", 0, 0.03, 0));
      g.add(part(BOX(1.4, 0.03, 0.06), "#140f1e", 0.6, 0.02, 0.4).rotateY(0.6));
      g.add(part(BOX(1.0, 0.03, 0.06), "#140f1e", -0.7, 0.02, -0.3).rotateY(-0.4));
    } else {
      g.add(part(BOX(2.2, 0.04, 2.0), "#463c62", 0, 0.02, 0));
    }
  } else if (type === "bench") {
    const wood = worn ? "#7c6f66" : "#b07a4a";
    g.add(part(BOX(1.6, 0.12, 0.5), wood, 0, 0.48, 0));
    g.add(part(BOX(1.6, 0.42, 0.08), wood, 0, 0.78, -0.22));
    const legs = worn ? [[-0.68, 0.18], [0.68, 0.18], [0.68, -0.18]] : [[-0.68, 0.18], [0.68, 0.18], [0.68, -0.18], [-0.68, -0.18]];
    legs.forEach(function (l) { g.add(part(BOX(0.1, 0.46, 0.1), "#3a3448", l[0], 0.23, l[1])); });
    if (worn) g.rotation.z = 0.2;   // sagging over the missing leg
  } else if (type === "post") {
    const post = new THREE.Group();
    post.add(part(new THREE.CylinderGeometry(0.08, 0.1, 1.5, 6), "#8a6a4a", 0, 0.75, 0));
    post.add(part(BOX(0.7, 0.32, 0.06), worn ? "#8a8494" : "#b893f3", 0.22, 1.3, 0));
    if (worn) post.rotation.z = 0.75;
    g.add(post);
  }
  return g;
}

/* --- Trees: a trunk and a crown. Pines are cones, leafy trees are lumpy balls. --- */
const TRUNK = new THREE.CylinderGeometry(0.15, 0.22, 1.4, 5);
const PINE = new THREE.ConeGeometry(1.1, 2.8, 6);
const LEAFY = new THREE.IcosahedronGeometry(1.3, 0);
const ROCK = new THREE.DodecahedronGeometry(0.8, 0);


/* ===== 3. CHUNKS =====
   The world is cut into squares of CHUNK × CHUNK units. Only the squares near you exist:
   when you walk on, new ones are made ahead and old ones far behind are thrown away.
   Because the land comes from the noise formula, a square you come back to is rebuilt exactly
   the same. Items remember their state through the save (section 6), not through the chunk. */
const CHUNK = 32;
const VIEW_RADIUS = 3;      // chunks in each direction around you: a 7 × 7 area
const chunks = new Map();   // "cx,cz" → { group, ground, items }
const items = new Map();    // item id → { id, type, x, z, group } for items in loaded chunks
const groundMeshes = [];    // what a click can land on

const scene = new THREE.Scene();

// Colour of a ground triangle by its height: sand at the water's edge, two greens, rock up high.
function groundColour(h, x, z) {
  if (h < WATER_LEVEL + 0.35) return new THREE.Color("#d9c38f");
  if (h > 22) return new THREE.Color("#eef0f6");   // snow on the peaks
  if (h > 9) return new THREE.Color("#8b8299");
  return new THREE.Color(noise(x * 0.15, z * 0.15) > 0.5 ? "#7fae5a" : "#6c9c4c");
}

function buildChunk(cx, cz) {
  const group = new THREE.Group();
  const x0 = cx * CHUNK;
  const z0 = cz * CHUNK;

  // --- Ground: a grid of 16 × 16 squares, each split into two triangles. ---
  // toNonIndexed gives every triangle its own three corners, so each can have one flat colour.
  const geometry = new THREE.PlaneGeometry(CHUNK, CHUNK, 16, 16).rotateX(-Math.PI / 2).toNonIndexed();
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + x0 + CHUNK / 2;
    const z = pos.getZ(i) + z0 + CHUNK / 2;
    pos.setY(i, heightAt(x, z));
  }
  const colours = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    // The middle of the triangle decides its colour.
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3 + x0 + CHUNK / 2;
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3 + z0 + CHUNK / 2;
    const c = y > WATER_LEVEL + 0.2 && roadQuery(x, z).dist < ROAD_HALF_WIDTH + 1.2 ? new THREE.Color("#8a7660") : groundColour(y, x, z);
    for (let k = 0; k < 3; k++) colours.set([c.r, c.g, c.b], (i + k) * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  const ground = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  ground.position.set(x0 + CHUNK / 2, 0, z0 + CHUNK / 2);
  ground.receiveShadow = true;
  group.add(ground);

  // --- Roads: the road cells whose middle lies in this chunk are drawn here. ---
  // Each piece becomes a ribbon: two corners per point, left and right of the road's centre line.
  const roadMeshes = [];
  for (let j = cz - 1; j <= cz + 2; j++) {
    for (let i = cx - 1; i <= cx + 2; i++) {
      const cell = roadCell(i, j);
      const m = cell.centre;
      if (m.x < x0 || m.x >= x0 + CHUNK || m.z < z0 || m.z >= z0 + CHUNK) continue;
      cell.pieces.forEach(function (piece) {
        const p = piece.points;
        const strip = [];
        const sides = p.map(function (pt, k) {
          // Sideways direction: at right angles to the way the road runs at this point.
          const a = p[Math.max(0, k - 1)], b = p[Math.min(p.length - 1, k + 1)];
          const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          const sx = -(b.z - a.z) / len * ROAD_HALF_WIDTH, sz = (b.x - a.x) / len * ROAD_HALF_WIDTH;
          return { lx: pt.x + sx, lz: pt.z + sz, rx: pt.x - sx, rz: pt.z - sz, y: pt.h + 0.08 };
        });
        for (let k = 0; k < sides.length - 1; k++) {
          const s = sides[k], t = sides[k + 1];
          strip.push(s.lx, s.y, s.lz, s.rx, s.y, s.rz, t.rx, t.y, t.rz);
          strip.push(s.lx, s.y, s.lz, t.rx, t.y, t.rz, t.lx, t.y, t.lz);
          const mx = (p[k].x + p[k + 1].x) / 2, mz = (p[k].z + p[k + 1].z) / 2;
          // Main roads get a dashed middle line.
          if (piece.main && k % 2 === 0) {
            const dash = part(BOX(0.14, 0.02, 1.0), "#f5dd86", mx, (s.y + t.y) / 2 + 0.02, mz);
            dash.rotation.y = Math.atan2(p[k + 1].x - p[k].x, p[k + 1].z - p[k].z);
            group.add(dash);
          }
          // A bridge: where the land under the road is water, add posts down into it.
          if (k % 3 === 0 && landHeight(mx, mz) < WATER_LEVEL) {
            const deck = (s.y + t.y) / 2;
            const bottom = landHeight(mx, mz);
            [[s.lx, s.lz], [s.rx, s.rz]].forEach(function (c) {
              group.add(part(BOX(0.4, deck - bottom, 0.4), "#6a5d8a", c[0], (deck + bottom) / 2, c[1]));
            });
          }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(strip, 3));
        geometry.computeVertexNormals();
        const road = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: "#3a3150", side: THREE.DoubleSide }));
        road.receiveShadow = true;
        road.userData.chunk = cx + "," + cz;
        group.add(road);
        groundMeshes.push(road);
        roadMeshes.push(road);
      });
      // Where pieces meet in the middle, a round patch hides the joins.
      if (cell.pieces.length > 1) {
        const patch = part(new THREE.CylinderGeometry(ROAD_HALF_WIDTH * 1.2, ROAD_HALF_WIDTH * 1.2, 0.1, 12), "#3a3150", m.x, m.h + 0.04, m.z);
        patch.userData.chunk = cx + "," + cz;
        group.add(patch);
        groundMeshes.push(patch);
      }
    }
  }

  // --- Trees and rocks: tried at 60 spots, kept where the land suits them. ---
  // "Forest-ness" is another noise layer, so trees grow in woods with open fields between.
  for (let i = 0; i < 60; i++) {
    const x = x0 + hash(cx * 61 + i, cz * 37) * CHUNK;
    const z = z0 + hash(cz * 59 + i, cx * 41) * CHUNK;
    const h = heightAt(x, z);
    if (h < WATER_LEVEL + 0.6 || roadQuery(x, z).dist < ROAD_HALF_WIDTH + 4) continue;
    if (Math.hypot(x - TOWN.x, z - TOWN.z) < TOWN.radius + 4) continue;
    const forest = noise(x * 0.04 + 7, z * 0.04 + 3);
    if (h > 9 && hash(i, cx + cz) > 0.7) {
      group.add(part(ROCK, "#8b8299", x, h + 0.3, z).rotateY(i));
    } else if (forest > 0.55 || hash(i, cz) > 0.93) {
      const tree = new THREE.Group();
      tree.add(part(TRUNK, "#6a4a32", 0, 0.7, 0));
      const pine = h > 5 || hash(i, cx) > 0.6;
      tree.add(pine ? part(PINE, "#3f6b3e", 0, 2.6, 0) : part(LEAFY, "#5a8a42", 0, 2.4, 0));
      const size = 0.8 + hash(i, i) * 0.6;
      tree.scale.set(size, size, size);
      tree.position.set(x, h, z);
      group.add(tree);
    }
  }

  // --- Worn things: a pothole on a road, a bench beside a main road, a trail post out in nature. ---
  // Potholes and benches go on the road pieces of the cells drawn in this chunk.
  const found = [];
  const localPieces = [];
  for (let j = cz - 1; j <= cz + 2; j++) {
    for (let i = cx - 1; i <= cx + 2; i++) {
      const cell = roadCell(i, j);
      const m = cell.centre;
      if (m.x >= x0 && m.x < x0 + CHUNK && m.z >= z0 && m.z < z0 + CHUNK) localPieces.push.apply(localPieces, cell.pieces);
    }
  }
  if (localPieces.length && hash(cx, cz * 77) < 0.55) {
    const piece = localPieces[Math.floor(hash(cx * 78, cz) * localPieces.length)];
    const pt = piece.points[4 + Math.floor(hash(cx, cz * 79) * 5)];
    if (landHeight(pt.x, pt.z) > WATER_LEVEL) found.push({ type: "pothole", x: pt.x, z: pt.z });
  }
  const mains = localPieces.filter(function (p) { return p.main; });
  if (mains.length && hash(cx * 81, cz) < 0.4 && !(cx === 0 && cz === -1)) {
    const p = mains[0].points;
    const a = p[5], b = p[7];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const side = hash(cx, cz * 83) < 0.5 ? -1 : 1;
    const ox = -(b.z - a.z) / len * side, oz = (b.x - a.x) / len * side;   // sideways, away from the road
    const x = p[6].x + ox * (ROAD_HALF_WIDTH + 1.8), z = p[6].z + oz * (ROAD_HALF_WIDTH + 1.8);
    if (heightAt(x, z) > WATER_LEVEL + 0.3) found.push({ type: "bench", x: x, z: z, turn: Math.atan2(-ox, -oz) });
  }
  if (hash(cx * 3, cz * 5) < 0.45) {
    const x = x0 + 6 + hash(cx, cz * 7) * 20;
    const z = z0 + 6 + hash(cz, cx * 7) * 20;
    if (heightAt(x, z) > WATER_LEVEL + 0.6 && roadQuery(x, z).dist > 8) found.push({ type: "post", x: x, z: z });
  }
  const chunkItems = found.map(function (f) {
    const item = { id: f.type + ":" + cx + "," + cz, type: f.type, x: f.x, z: f.z, turn: f.turn || 0, group: null };
    placeItem(item);
    group.add(item.group);
    items.set(item.id, item);
    return item.id;
  });

  scene.add(group);
  groundMeshes.push(ground);
  ground.userData.chunk = cx + "," + cz;
  chunks.set(cx + "," + cz, { group: group, ground: ground, items: chunkItems, roads: roadMeshes });
}

// (Re)build an item's shapes, worn or fixed depending on the save.
function placeItem(item) {
  const parent = item.group && item.group.parent;
  if (item.group && parent) parent.remove(item.group);
  item.group = buildItem(item.type, !save.fixed.includes(item.id));
  const y = item.type === "pothole" ? roadQuery(item.x, item.z).h + 0.08 : heightAt(item.x, item.z);
  item.group.position.set(item.x, y, item.z);
  item.group.rotation.y += item.turn;
  item.group.userData.itemId = item.id;
  item.group.traverse(function (o) { o.userData.itemId = item.id; }); // so a click on any part finds the item
  if (parent) parent.add(item.group);
}

function removeChunk(key) {
  const chunk = chunks.get(key);
  scene.remove(chunk.group);
  chunk.items.forEach(function (id) { items.delete(id); });
  // Free the ground's memory on the graphics card (shared shapes and colours are kept).
  chunk.ground.geometry.dispose();
  chunk.ground.material.dispose();
  chunk.roads.forEach(function (r) { r.geometry.dispose(); r.material.dispose(); });
  for (let i = groundMeshes.length - 1; i >= 0; i--) {
    if (groundMeshes[i].userData.chunk === key) groundMeshes.splice(i, 1);
  }
  chunks.delete(key);
}

// Make the chunks around you, remove the ones far away. Called when you enter a new chunk.
function updateChunks(px, pz) {
  const pcx = Math.floor(px / CHUNK);
  const pcz = Math.floor(pz / CHUNK);
  for (let dz = -VIEW_RADIUS; dz <= VIEW_RADIUS; dz++) {
    for (let dx = -VIEW_RADIUS; dx <= VIEW_RADIUS; dx++) {
      if (!chunks.has((pcx + dx) + "," + (pcz + dz))) buildChunk(pcx + dx, pcz + dz);
    }
  }
  chunks.forEach(function (chunk, key) {
    const [cx, cz] = key.split(",").map(Number);
    if (Math.abs(cx - pcx) > VIEW_RADIUS + 1 || Math.abs(cz - pcz) > VIEW_RADIUS + 1) removeChunk(key);
  });
  // The chunk you're in and its neighbours count as explored, for the map.
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const key = (pcx + dx) + "," + (pcz + dz);
      if (!save.explored.includes(key)) save.explored.push(key);
    }
  }
  store();
}


/* ===== 4. THE TOWN AND THE CREW ===== */

function buildHouse(x, z, w, d, wall, roof, turn) {
  const house = new THREE.Group();
  house.add(part(BOX(w, 3, d), wall, 0, 1.5, 0));
  // A pitched roof: a 4-sided cone squashed to the house's size and turned to sit square.
  const top = part(new THREE.ConeGeometry(Math.max(w, d) * 0.75, 2, 4), roof, 0, 4, 0);
  top.rotation.y = Math.PI / 4;
  top.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
  house.add(top);
  // Windows that glow at night: an "emissive" colour gives off its own light.
  const glass = new THREE.MeshLambertMaterial({ color: "#2a2340", emissive: "#f5dd86", emissiveIntensity: 0 });
  windowMaterials.push(glass);
  [-w / 4, w / 4].forEach(function (wx) {
    const win = new THREE.Mesh(BOX(0.7, 0.7, 0.05), glass);
    win.position.set(wx, 1.8, d / 2 + 0.03);
    house.add(win);
  });
  house.position.set(x, TOWN.height, z);
  house.rotation.y = turn || 0;
  scene.add(house);
}

const windowMaterials = [];

function buildTown() {
  // The square: a slab of paving.
  const square = part(BOX(26, 0.2, 18), "#a99dc6", TOWN.x, TOWN.height - 0.05, TOWN.z);
  scene.add(square);
  groundMeshes.push(square);
  // The depot (big, with a garage door) and a few houses around the square.
  buildHouse(-9, -22, 9, 6, "#6a5d8a", "#3f3560");
  scene.add(part(BOX(3.2, 2.2, 0.06), "#2a2340", -9, TOWN.height + 1.1, -18.96));
  buildHouse(5, -25, 5, 5, "#c0a080", "#a0506e");
  buildHouse(11, -21, 5, 5, "#b8b0c8", "#7a55c8", -Math.PI / 2);
  buildHouse(-16, -6, 5, 5, "#c8b890", "#3f68b0", Math.PI / 2);
  // A sign that says what this place is, in the game's own world.
  const sign = new THREE.Group();
  sign.add(part(new THREE.CylinderGeometry(0.08, 0.08, 2, 6), "#6a5d8a", 0, 1, 0));
  sign.add(part(BOX(1.8, 0.6, 0.08), "#b893f3", 0, 2, 0));
  sign.position.set(2.5, TOWN.height, -4);
  scene.add(sign);
}

/* The crew member walks between spots in town. At each spot something is worn; they work on
   it for a few seconds (kneeling, hammering), it gets fixed, and they move on. After a while
   it wears again. That's not failure: that's maintenance, and it never stops. */
const crew = {
  person: null,
  spots: [{ x: -4, z: -9 }, { x: 6, z: -11 }, { x: 4, z: -19 }],
  at: 0,
  state: "working",       // "walking" or "working"
  timer: 0,
  benches: [],            // one bench per spot; worn or fixed
};

function buildCrew() {
  crew.person = buildPerson({ body: "#f5dd86", legs: "#3f3a6a", cap: "#b893f3" });
  crew.person.group.traverse(function (o) { o.userData.crew = true; });
  scene.add(crew.person.group);
  crew.spots.forEach(function (s, i) {
    const bench = { worn: i !== 1, group: null, spot: s };
    crew.benches.push(bench);
    setCrewBench(bench, bench.worn);
  });
  const first = crew.spots[0];
  crew.person.group.position.set(first.x + 1.1, TOWN.height, first.z);
}

function setCrewBench(bench, worn) {
  if (bench.group) scene.remove(bench.group);
  bench.worn = worn;
  bench.group = buildItem("bench", worn);
  bench.group.position.set(bench.spot.x, TOWN.height, bench.spot.z);
  scene.add(bench.group);
}

function updateCrew(dt, time) {
  const p = crew.person;
  const spot = crew.spots[crew.at];
  crew.timer += dt;
  if (crew.state === "working") {
    // Kneel and swing the right arm like a hammer.
    p.group.position.y = TOWN.height - 0.25;
    p.armR.rotation.x = -1.2 + Math.sin(time * 10) * 0.6;
    p.group.rotation.y = -Math.PI / 2;
    if (crew.timer > 6) {
      setCrewBench(crew.benches[crew.at], false);
      // The previous spot wears again while they're away.
      const back = crew.benches[(crew.at + crew.spots.length - 1) % crew.spots.length];
      setCrewBench(back, true);
      crew.at = (crew.at + 1) % crew.spots.length;
      crew.state = "walking";
      crew.timer = 0;
      p.armR.rotation.x = 0;
    }
  } else {
    const target = { x: crew.spots[crew.at].x + 1.1, z: crew.spots[crew.at].z };
    const dx = target.x - p.group.position.x;
    const dz = target.z - p.group.position.z;
    const dist = Math.hypot(dx, dz);
    p.group.position.y = TOWN.height;
    if (dist < 0.1) {
      crew.state = "working";
      crew.timer = 0;
    } else {
      const step = Math.min(dist, 2.2 * dt);
      p.group.position.x += dx / dist * step;
      p.group.position.z += dz / dist * step;
      p.group.rotation.y = Math.atan2(dx, dz);
      swing(p, time, 1);
    }
  }
  void spot;
}

// Swing legs and arms while walking. `amount` 0 = still, 1 = full stride.
function swing(p, time, amount) {
  const s = Math.sin(time * 9) * 0.6 * amount;
  p.legL.rotation.x = s;
  p.legR.rotation.x = -s;
  p.armL.rotation.x = -s * 0.8;
  p.armR.rotation.x = s * 0.8;
}

const CREW_LINES = [
  "Fixing this one again. That's the job.",
  "Every round it gets a bit better.",
  "Found anything broken out there? Fix it and put it on your map.",
  "The road works out east have a way round. Nobody gets stuck.",
];


/* ===== 5. YOU ===== */

const you = {
  person: null,
  board: null,
  x: 2,
  z: -5,
  heading: 0,          // which way you face, in radians
  skating: false,
  target: null,        // where you're walking to after a click: { x, z }
  goingTo: null,       // the item or crew you clicked, to talk to when you arrive
  warnedGrass: false,
  swimming: false,
  air: 0,             // height above the ground while jumping
  vy: 0,              // up/down speed while jumping
  airTime: 0,
  trick: false,       // doing a kickflip in this jump
};

function buildYou() {
  you.person = buildPerson({ body: "#2f8a9a", legs: "#2b2440", cap: "#3f3560" });
  you.board = buildBoard();
  you.board.visible = false;
  you.person.group.add(you.board);
  scene.add(you.person.group);
}

// Space: jump. On the board it's a kickflip. Not while already in the air, or swimming.
function jump() {
  if (you.air > 0 || you.swimming) return;
  you.vy = you.skating ? 7 : 5.5;
  you.air = 0.001;
  you.airTime = 0;
  you.trick = true;
}

function setSkating(on) {
  you.skating = on;
  you.board.visible = on;
  document.getElementById("board-button").setAttribute("aria-pressed", on ? "true" : "false");
}

const held = new Set();     // keys held down right now

function updateYou(dt, time) {
  // Which way to go: keys move relative to the camera; otherwise towards a clicked target.
  let mx = 0;
  let mz = 0;
  const forward = (held.has("w") || held.has("arrowup") ? 1 : 0) - (held.has("s") || held.has("arrowdown") ? 1 : 0);
  const right = (held.has("d") || held.has("arrowright") ? 1 : 0) - (held.has("a") || held.has("arrowleft") ? 1 : 0);
  if (forward || right) {
    you.target = null;
    you.goingTo = null;
    // The camera looks along (-sin yaw, -cos yaw); "right" is 90° from that.
    mx = -Math.sin(cam.yaw) * forward + Math.cos(cam.yaw) * right;
    mz = -Math.cos(cam.yaw) * forward - Math.sin(cam.yaw) * right;
  } else if (you.target) {
    mx = you.target.x - you.x;
    mz = you.target.z - you.z;
    const dist = Math.hypot(mx, mz);
    const stopAt = you.goingTo ? 2 : 0.2;   // stop a step away from things you clicked
    if (dist < stopAt) {
      you.target = null;
      mx = 0;
      mz = 0;
      if (you.goingTo) { const g = you.goingTo; you.goingTo = null; interact(g); }
    }
  }

  const moving = mx !== 0 || mz !== 0;

  // Water: how deep is it where you stand? On a road (or bridge) you're never in the water.
  const roadHere = roadQuery(you.x, you.z).dist < ROAD_HALF_WIDTH;
  const depth = roadHere ? 0 : WATER_LEVEL - heightAt(you.x, you.z);
  you.swimming = depth > 0.9;
  if (you.swimming && you.skating) {
    setSkating(false);
    toast("Board under your arm. Swimming!");
  }

  if (moving) {
    const len = Math.hypot(mx, mz);
    const smooth = roadHere || Math.hypot(you.x - TOWN.x, you.z - TOWN.z) < 14;
    // Boards are fast on smooth ground and slow on grass. Water slows everyone down.
    let speed = 4.5;
    if (you.skating) speed = smooth ? 11 : 4;
    if (depth > 0.2) speed = you.swimming ? 2.2 : 3;   // wading or swimming
    if (you.skating && !smooth && !you.warnedGrass) {
      toast("Grass isn't great for skating");
      you.warnedGrass = true;
    }
    you.x += mx / len * speed * dt;
    you.z += mz / len * speed * dt;
    you.heading = Math.atan2(mx, mz);
  }

  // Jumping: "air" is how high you are above the ground, "vy" how fast you go up (negative: down).
  // Gravity pulls vy down every frame; when you touch the ground again you've landed.
  if (you.air > 0 || you.vy > 0) {
    you.vy -= 18 * dt;
    you.air += you.vy * dt;
    you.airTime += dt;
    if (you.air <= 0) {
      you.air = 0;
      you.vy = 0;
      if (you.trick) toast(you.skating ? "Kickflip! Landed it." : "Nice jump.");
      you.trick = false;
    }
  }

  let groundY = standHeight(you.x, you.z);
  if (you.swimming) groundY = WATER_LEVEL - 1.35;   // shoulders under water, head above
  const g = you.person.group;
  g.position.set(you.x, groundY + you.air + (you.skating ? 0.18 : 0), you.z);
  // Turn smoothly towards the heading instead of snapping.
  let turn = you.heading - g.rotation.y;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));   // the short way round
  g.rotation.y += turn * Math.min(1, dt * 10);
  if (you.swimming) {
    // Arms go round like a crawl stroke, legs kick a little.
    swing(you.person, time, 0.4);
    you.person.armL.rotation.x = time * 5;
    you.person.armR.rotation.x = time * 5 + Math.PI;
    g.rotation.z = 0;
  } else if (you.skating) {
    // On a board you stand still and lean a little.
    swing(you.person, time, 0);
    g.rotation.z = moving ? -turn * 0.3 : 0;
  } else {
    swing(you.person, time, moving ? 1 : 0);
    g.rotation.z = 0;
  }
  // The kickflip: the board spins once around its long side during the jump.
  // A jump with speed 7 and gravity 18 lasts 2 × 7 / 18 seconds; the spin fills that time.
  you.board.rotation.z = you.trick && you.skating ? Math.min(1, you.airTime / (2 * 7 / 18)) * Math.PI * 2 : 0;
  you.board.position.y = -0.18;
  return moving;
}


/* --- The camera: behind and above you, turned with drag or Q/E, zoomed with the wheel. ---
   yaw = how far it's turned around you, pitch = how high it looks down from, distance = how far. */
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
const cam = { yaw: 0.6, pitch: 0.62, distance: 18, focus: new THREE.Vector3(you.x, 2, you.z) };

function updateCamera(dt) {
  if (held.has("q")) cam.yaw += dt * 1.8;
  if (held.has("e")) cam.yaw -= dt * 1.8;
  // Glide after you rather than sticking rigidly: feels smoother.
  const p = you.person.group.position;
  cam.focus.lerp(new THREE.Vector3(p.x, p.y + 1.4, p.z), Math.min(1, dt * 6));
  camera.position.set(
    cam.focus.x + Math.sin(cam.yaw) * Math.cos(cam.pitch) * cam.distance,
    cam.focus.y + Math.sin(cam.pitch) * cam.distance,
    cam.focus.z + Math.cos(cam.yaw) * Math.cos(cam.pitch) * cam.distance
  );
  // Never let the camera dip under a hill.
  const floor = heightAt(camera.position.x, camera.position.z) + 1;
  if (camera.position.y < floor) camera.position.y = floor;
  camera.lookAt(cam.focus);
}


/* ===== 6. FIXING, MAPPING AND SAVING =====
   Your progress lives in the browser's own storage (localStorage), so it's still there next
   visit. Nothing is sent anywhere. */
const SAVE_KEY = "oso-save-1";
const save = loadSave();

function loadSave() {
  try {
    const data = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (data && data.fixed) return data;
  } catch (e) {}
  return { fixed: [], mapped: [], explored: [] };  // mapped: [{ id, type, x, z }]
}

function store() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {}
  document.getElementById("tally-fixed").textContent = save.fixed.length;
  document.getElementById("tally-mapped").textContent = save.mapped.length;
}

function isMapped(id) { return save.mapped.some(function (m) { return m.id === id; }); }

function fix(item) {
  if (!save.fixed.includes(item.id)) save.fixed.push(item.id);
  placeItem(item);
  store();
  toast("Fixed!");
  showItemDialog(item);
}

function mapIt(item) {
  if (!isMapped(item.id)) save.mapped.push({ id: item.id, type: item.type, x: Math.round(item.x * 10) / 10, z: Math.round(item.z * 10) / 10 });
  store();
  toast("On your map");
  showItemDialog(item);
}

// What happens when you reach something you clicked.
function interact(thing) {
  if (thing === "crew") {
    showDialog("Crew", CREW_LINES[Math.floor(Math.random() * CREW_LINES.length)], [{ label: "Bye", run: hideDialog }]);
  } else if (items.has(thing)) {
    showItemDialog(items.get(thing));
  }
}

function showItemDialog(item) {
  const info = ITEM_INFO[item.type];
  const worn = !save.fixed.includes(item.id);
  const actions = [];
  if (worn) actions.push({ label: "Fix it", main: true, run: function () { fix(item); } });
  if (!isMapped(item.id)) actions.push({ label: "Map it", main: !worn, run: function () { mapIt(item); } });
  actions.push({ label: "Leave it", run: hideDialog });
  showDialog(info.name, worn ? info.worn : info.fixed, actions);
}


/* ===== 7. THE MAP SCREEN =====
   Drawn on a flat 2D canvas: every explored chunk, coloured by what's there (water, sand,
   grass, rock, road), plus what you put on the map, plus you. Unexplored land stays dark. */
const mapCanvas = document.getElementById("map-canvas");

function drawMap() {
  const ctx = mapCanvas.getContext("2d");
  const size = mapCanvas.width;
  ctx.fillStyle = "#19122c";
  ctx.fillRect(0, 0, size, size);
  // Fit everything explored (and you) into the square, with a margin.
  const keys = save.explored.map(function (k) { return k.split(",").map(Number); });
  let minX = Math.floor(you.x / CHUNK);
  let maxX = minX;
  let minZ = Math.floor(you.z / CHUNK);
  let maxZ = minZ;
  keys.forEach(function (k) {
    minX = Math.min(minX, k[0]); maxX = Math.max(maxX, k[0]);
    minZ = Math.min(minZ, k[1]); maxZ = Math.max(maxZ, k[1]);
  });
  const span = Math.max(maxX - minX + 1, maxZ - minZ + 1) * CHUNK;
  const scale = size / span;                                  // map pixels per world unit
  const left = (minX + maxX + 1) / 2 * CHUNK - span / 2;      // world x at the map's left edge
  const top = (minZ + maxZ + 1) / 2 * CHUNK - span / 2;
  const step = Math.max(2, Math.ceil(1 / scale));             // sample every few units
  keys.forEach(function (k) {
    for (let z = k[1] * CHUNK; z < (k[1] + 1) * CHUNK; z += step) {
      for (let x = k[0] * CHUNK; x < (k[0] + 1) * CHUNK; x += step) {
        const h = heightAt(x, z);
        let c = "#6c9c4c";
        if (onRoad(x, z)) c = "#3a3150";
        else if (h < WATER_LEVEL) c = "#2f5d84";
        else if (h < WATER_LEVEL + 0.35) c = "#d9c38f";
        else if (h > 9) c = "#8b8299";
        else if (Math.hypot(x - TOWN.x, z - TOWN.z) < 13) c = "#a99dc6";
        ctx.fillStyle = c;
        ctx.fillRect(Math.floor((x - left) * scale), Math.floor((z - top) * scale), Math.ceil(step * scale), Math.ceil(step * scale));
      }
    }
  });
  save.mapped.forEach(function (m) {
    ctx.fillStyle = save.fixed.includes(m.id) ? "#89e18a" : "#f6728a";
    ctx.fillRect(Math.round((m.x - left) * scale) - 4, Math.round((m.z - top) * scale) - 4, 8, 8);
  });
  ctx.fillStyle = "#f5dd86";
  ctx.fillRect(Math.round((you.x - left) * scale) - 5, Math.round((you.z - top) * scale) - 5, 10, 10);
}

function openMap() {
  drawMap();
  document.getElementById("save-note").textContent = "";
  document.getElementById("map-screen").hidden = false;
}

function closeMap() { document.getElementById("map-screen").hidden = true; }

/* Save as GeoJSON: an open, standard format for map data that programs like QGIS can read.
   Coordinates are this world's own units (x east, z south), not real-world positions. */
document.getElementById("save-map").addEventListener("click", function () {
  const geojson = {
    type: "FeatureCollection",
    name: "My map of the Open Source Outside world",
    features: save.mapped.map(function (m) {
      return {
        type: "Feature",
        geometry: { type: "Point", coordinates: [m.x, -m.z] },
        properties: { kind: m.type, condition: save.fixed.includes(m.id) ? "fixed" : "worn" },
      };
    }),
  };
  const file = new Blob([JSON.stringify(geojson, null, 2)], { type: "application/geo+json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "my-map.geojson";
  link.click();
  URL.revokeObjectURL(link.href);
  document.getElementById("save-note").textContent =
    "Saved as my-map.geojson. It's yours: open it in QGIS, or put it on your own server.";
});

document.getElementById("map-button").addEventListener("click", openMap);
document.getElementById("close-map").addEventListener("click", closeMap);


/* ===== 8. SCREENS: start, dialog, toast ===== */

const dialog = document.getElementById("dialog");

// Show the dialog box with a name, a line of text and buttons: [{ label, run, main }].
function showDialog(name, text, actions) {
  document.getElementById("dialog-name").textContent = name;
  document.getElementById("dialog-text").textContent = text;
  const row = document.getElementById("dialog-actions");
  row.replaceChildren();
  actions.forEach(function (a) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "button" + (a.main ? " button-main" : "");
    b.textContent = a.label;
    b.addEventListener("click", a.run);
    row.appendChild(b);
  });
  dialog.hidden = false;
}

function hideDialog() { dialog.hidden = true; }

let toastTimer = null;
function toast(text) {
  const t = document.getElementById("toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.classList.remove("show"); }, 1600);
}

let started = false;
document.getElementById("start-button").addEventListener("click", function () {
  started = true;
  document.getElementById("start").hidden = true;
  document.querySelector(".hud-top").hidden = false;
  // Full screen makes it feel like a game, not a web page. Some browsers say no; that's fine.
  if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
  showDialog("Crew", "Morning! Grab a board and have a look around. If you find something broken, fix it, and put it on your map.", [
    { label: "Grab a board", main: true, run: function () { setSkating(true); hideDialog(); } },
    { label: "I'll walk", run: hideDialog },
  ]);
});

document.getElementById("board-button").addEventListener("click", function () { setSkating(!you.skating); });


/* ===== 9. INPUT ===== */

const canvas = document.getElementById("world");
const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const raycaster = new THREE.Raycaster();
let press = null;

canvas.addEventListener("pointerdown", function (event) {
  press = { x: event.clientX, y: event.clientY, moved: 0 };
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", function (event) {
  if (!press) return;
  const dx = event.clientX - press.x;
  const dy = event.clientY - press.y;
  press.moved += Math.abs(dx) + Math.abs(dy);
  press.x = event.clientX;
  press.y = event.clientY;
  if (press.moved > 6) {
    // Dragging turns the camera around you, and tilts it up and down.
    cam.yaw -= dx * 0.006;
    cam.pitch = Math.min(1.25, Math.max(0.25, cam.pitch + dy * 0.004));
  }
});

canvas.addEventListener("pointerup", function (event) {
  if (press && press.moved <= 6 && started) clickAt(event.clientX, event.clientY);
  press = null;
});

// A click: find what's under the pointer. An item or the crew: walk there and talk.
// The ground: walk there.
function clickAt(sx, sy) {
  const pointer = new THREE.Vector2(sx / window.innerWidth * 2 - 1, -(sy / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const things = [crew.person.group];
  items.forEach(function (item) { things.push(item.group); });
  const hitThing = raycaster.intersectObjects(things, true)[0];
  if (hitThing) {
    const o = hitThing.object.userData;
    if (o.crew) {
      const c = crew.person.group.position;
      you.target = { x: c.x, z: c.z };
      you.goingTo = "crew";
    } else if (o.itemId) {
      const item = items.get(o.itemId);
      you.target = { x: item.x, z: item.z };
      you.goingTo = item.id;
    }
    hideDialog();
    return;
  }
  const hitGround = raycaster.intersectObjects(groundMeshes, false)[0];
  if (hitGround) {
    you.target = { x: hitGround.point.x, z: hitGround.point.z };
    you.goingTo = null;
    hideDialog();
  }
}

canvas.addEventListener("wheel", function (event) {
  event.preventDefault();
  cam.distance = Math.min(34, Math.max(7, cam.distance + event.deltaY * 0.02));
}, { passive: false });

document.addEventListener("keydown", function (event) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const key = event.key.toLowerCase();
  if (["w", "a", "s", "d", "q", "e", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
    held.add(key);
    if (key.startsWith("arrow")) event.preventDefault();
  }
  if (!started) return;
  if (key === "b") setSkating(!you.skating);
  if (key === " ") {
    event.preventDefault();   // don't scroll the page
    jump();
  }
  if (key === "m") { if (document.getElementById("map-screen").hidden) openMap(); else closeMap(); }
  if (key === "escape") { hideDialog(); closeMap(); }
});

document.addEventListener("keyup", function (event) { held.delete(event.key.toLowerCase()); });
window.addEventListener("blur", function () { held.clear(); });


/* ===== 10. DAY AND NIGHT =====
   Light comes from two sources: a "hemisphere" light (soft light from the sky above and
   the ground below) and a "directional" light (the sun or moon, which casts the shadows).
   Fog in the sky's colour hides the edge of the generated land, so the world seems endless. */
const skyLight = new THREE.HemisphereLight("#ffffff", "#444444", 1);
const sun = new THREE.DirectionalLight("#ffffff", 1);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
// The shadow covers a 70 × 70 area that follows you; outside it, things cast no shadow.
Object.assign(sun.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, near: 1, far: 120 });
scene.add(skyLight, sun, sun.target);

const water = new THREE.Mesh(
  new THREE.PlaneGeometry(500, 500).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({ color: "#4a86b8", transparent: true, opacity: 0.85, flatShading: true })
);
scene.add(water);

const TIMES = {
  day:   { sky: "#c9b8ec", ground: "#7a6a5a", hemi: 1.2, light: "#fff4e0", sun: 2.2, windows: 0 },
  night: { sky: "#1b1430", ground: "#1a1426", hemi: 0.35, light: "#8f9fff", sun: 0.55, windows: 1.2 },
};

function currentTheme() {
  const chosen = document.documentElement.dataset.theme;
  if (chosen) return chosen;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

function applyTime() {
  const t = currentTheme() === "light" ? TIMES.day : TIMES.night;
  scene.background = new THREE.Color(t.sky);
  scene.fog = new THREE.Fog(t.sky, 45, 110);
  skyLight.color.set(t.sky);
  skyLight.groundColor.set(t.ground);
  skyLight.intensity = t.hemi;
  sun.color.set(t.light);
  sun.intensity = t.sun;
  windowMaterials.forEach(function (m) { m.emissiveIntensity = t.windows; });
  document.getElementById("theme-button").setAttribute("aria-label", currentTheme() === "dark" ? "Switch to day" : "Switch to night");
}

document.getElementById("theme-button").addEventListener("click", function () {
  const next = currentTheme() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("theme", next); } catch (e) {}
  applyTime();
});


/* ===== 11. THE GAME LOOP ===== */

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}

let lastChunk = "";
let last = performance.now();

function tick(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const time = now / 1000;

  updateYou(dt, time);
  updateCrew(dt, time);
  updateCamera(dt);

  // New chunk under your feet? Build what's ahead, drop what's far behind.
  const here = Math.floor(you.x / CHUNK) + "," + Math.floor(you.z / CHUNK);
  if (here !== lastChunk) {
    lastChunk = here;
    updateChunks(you.x, you.z);
  }

  // The sun, its shadow area and the water follow you around.
  sun.position.set(you.x + 30, 50, you.z + 20);
  sun.target.position.set(you.x, 0, you.z);
  water.position.set(Math.round(you.x / 10) * 10, WATER_LEVEL, Math.round(you.z / 10) * 10);

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

window.addEventListener("resize", resize);
resize();
buildTown();
buildCrew();
buildYou();
applyTime();
store();
updateChunks(you.x, you.z);
requestAnimationFrame(tick);
