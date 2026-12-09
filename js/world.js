/*
  world.js: the 3D world around you, made in chunks.

  The world is cut into squares of CHUNK × CHUNK units. Only the squares near you exist: new
  ones are made ahead of you, far ones are thrown away. A chunk you come back to is rebuilt the
  same, because the land comes from formulas (land.js). Your changes (fixed things, cut trees)
  come from the save (state.js).

  Also here, because many files need them:
    scene        the three.js scene everything is added to
    clickables   things a click can hit; each has userData.thing = { kind, ... }
    groundMeshes what a click on the ground can land on
    solids       walls you can't walk through (houses, shops); see blocked()
*/

import * as THREE from "../vendor/three.module.js";
import {
  WATER_LEVEL, ROAD_HALF_WIDTH, TOWN, inCity, hash, noise, smoothstep01,
  landHeight, roadCell, roadQuery, railQuery, heightAt, standHeight, skatePark, flatAreaNear,
} from "./land.js";
import { buildTowns, villageNear } from "./towns.js";
import { part, BOX, ROCK, buildItem, buildTree, buildStump, brickTexture, buildBike, buildBoard, buildWagon, buildRock, buildFire, buildPole } from "./shapes.js";
import { TREE_KINDS, ROCK_KINDS } from "./items.js";
import { save, store, level } from "./state.js";
import { makeObstacle, addObstacle, removeChunkObstacles, TYPES } from "./obstacles.js";
import { spawnCreature, removeChunkCreatures } from "./creatures.js";

export const scene = new THREE.Scene();
export const CHUNK = 32;
let VIEW_RADIUS = 3;                 // chunks around you: a 7 × 7 area
const chunks = new Map();              // "cx,cz" → { group, ground, roads, items, trees }
export const items = new Map();        // item id → { id, type, x, z, turn, group }
export const trees = new Map();        // tree id → { id, x, z, pine, size, group, chunk }
export const clickables = new Set();
export const bikes = new Map();        // bike id → { id, x, z, angle, colour, group }
export const boards = new Map();       // things lying around to pick up: id → { id, item ("board"/"pole"), x, z, group }
export const rocks = new Map();        // rock id → { id, kind, x, z, group, chunk, emptyUntil }
export const fires = new Map();        // campfire id → { data, group }
export const wagons = new Map();       // wagon id → { data (from save.wagons), group }
export const built = new Map();        // built id → obstacle
export const groundMeshes = [];


/* ===== Solids: things you can't walk through =====
   Each solid is a rectangle (centre, half width, half depth, turned by an angle).
   They're kept in a grid of 8 × 8 buckets, so a check only looks at the solids nearby. */
const solidGrid = new Map();
function bucket(x, z) { return Math.floor(x / 8) + "," + Math.floor(z / 8); }

export function addSolid(x, z, w, d, angle) {
  const s = { x: x, z: z, hw: w / 2, hd: d / 2, cos: Math.cos(angle || 0), sin: Math.sin(angle || 0) };
  // Put it in every bucket it might reach.
  const r = Math.hypot(s.hw, s.hd);
  for (let bx = Math.floor((x - r) / 8); bx <= Math.floor((x + r) / 8); bx++) {
    for (let bz = Math.floor((z - r) / 8); bz <= Math.floor((z + r) / 8); bz++) {
      const k = bx + "," + bz;
      if (!solidGrid.has(k)) solidGrid.set(k, []);
      solidGrid.get(k).push(s);
    }
  }
}

// Is a body of radius r at (x, z) inside any solid? Turn the point into the solid's own
// directions (undo its angle), then it's a simple "inside the box" check.
export function blocked(x, z, r) {
  const list = solidGrid.get(bucket(x, z));
  if (!list) return false;
  return list.some(function (s) {
    const dx = x - s.x, dz = z - s.z;
    const lx = dx * s.cos - dz * s.sin;
    const lz = dx * s.sin + dz * s.cos;
    return Math.abs(lx) < s.hw + r && Math.abs(lz) < s.hd + r;
  });
}


/* ===== Ground colours ===== */
function groundColour(h, x, z) {
  if (h < WATER_LEVEL + 0.35) return new THREE.Color("#d9c38f");   // sand
  if (h > 22) return new THREE.Color("#eef0f6");                   // snow
  if (h > 9) return new THREE.Color("#8b8299");                    // rock
  return new THREE.Color(noise(x * 0.15, z * 0.15) > 0.5 ? "#7fae5a" : "#6c9c4c");
}

// Brick for city streets, asphalt outside. The brick texture is shared by every road.
const brick = brickTexture(["#9a4a3a", "#a8553f", "#8c4234", "#b0614a"], "#5a3a32");
const brickRoad = new THREE.MeshLambertMaterial({ map: brick, side: THREE.DoubleSide });
const asphalt = new THREE.MeshLambertMaterial({ color: "#3a3150", side: THREE.DoubleSide });


/* ===== Building a chunk ===== */
function buildChunk(cx, cz) {
  const key = cx + "," + cz;
  const group = new THREE.Group();
  const x0 = cx * CHUNK;
  const z0 = cz * CHUNK;

  // --- Ground: a 16 × 16 grid of squares, two triangles each, one flat colour per triangle. ---
  const geometry = new THREE.PlaneGeometry(CHUNK, CHUNK, 16, 16).rotateX(-Math.PI / 2).toNonIndexed();
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, heightAt(pos.getX(i) + x0 + CHUNK / 2, pos.getZ(i) + z0 + CHUNK / 2));
  }
  const colours = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3 + x0 + CHUNK / 2;
    const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3 + z0 + CHUNK / 2;
    let c;
    const nearRoad = y > WATER_LEVEL + 0.2 && roadQuery(x, z).dist < ROAD_HALF_WIDTH + 1.6;
    if (nearRoad) c = new THREE.Color(inCity(x, z) ? "#b9ae9c" : "#8a7660");   // pavement / verge
    else c = groundColour(y, x, z);
    for (let k = 0; k < 3; k++) colours.set([c.r, c.g, c.b], (i + k) * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  const ground = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  ground.position.set(x0 + CHUNK / 2, 0, z0 + CHUNK / 2);
  ground.receiveShadow = true;
  ground.userData.chunk = key;
  group.add(ground);
  groundMeshes.push(ground);

  // --- Roads: the road cells whose middle lies in this chunk are drawn here. ---
  const roadMeshes = [];
  const localPieces = [];
  for (let j = cz - 1; j <= cz + 2; j++) {
    for (let i = cx - 1; i <= cx + 2; i++) {
      const cell = roadCell(i, j);
      const m = cell.centre;
      if (m.x < x0 || m.x >= x0 + CHUNK || m.z < z0 || m.z >= z0 + CHUNK) continue;
      cell.pieces.forEach(function (piece) {
        localPieces.push(piece);
        roadMeshes.push(buildRoadPiece(piece, group, key));
      });
      if (cell.pieces.length > 1) {
        // Where pieces meet in the middle, a round patch hides the joins.
        const city = inCity(m.x, m.z);
        const patch = new THREE.Mesh(new THREE.CylinderGeometry(ROAD_HALF_WIDTH * 1.2, ROAD_HALF_WIDTH * 1.2, 0.1, 12), city ? brickRoad : asphalt);
        patch.position.set(m.x, m.h + 0.04, m.z);
        patch.receiveShadow = true;
        patch.userData.chunk = key;
        group.add(patch);
        groundMeshes.push(patch);
        roadMeshes.push(patch);
      }
    }
  }

  // --- Skate parks: a concrete plaza with ramps, for the cells that have one (see land.js). ---
  for (let j = cz - 1; j <= cz + 2; j++) {
    for (let i = cx - 1; i <= cx + 2; i++) {
      const park = skatePark(i, j);
      if (!park || park.x < x0 || park.x >= x0 + CHUNK || park.z < z0 || park.z >= z0 + CHUNK) continue;
      const slab = part(BOX(18, 0.1, 18), "#b8b4bc", park.x, park.h, park.z);
      slab.userData.chunk = key;
      group.add(slab);
      groundMeshes.push(slab);
      const y = park.h + 0.05;
      // Two quarter pipes facing each other, a fun box between, a rail, a ledge and a kicker.
      [
        ["quarter", 0, -7, Math.PI], ["quarter", 0, 7, 0], ["funbox", 0, 0, Math.PI / 2],
        ["rail", -5, 3.5, Math.PI / 2], ["ledge", 5, -3.5, Math.PI / 2], ["kicker", -5, -3.5, Math.PI / 2],
      ].forEach(function (s) {
        addObstacle(makeObstacle(s[0], park.x + s[1], park.z + s[2], s[3], y), group);
      });
    }
  }

  // --- Villages and railway track (see towns.js). Their meshes are freed with the roads. ---
  buildTowns(cx, cz, group, key, { addSolid: addSolid, spawnCreature: spawnCreature }).forEach(function (m) { roadMeshes.push(m); });

  // --- Skate spots along the roads: kickers on the road, ledges and rails on the pavement. ---
  localPieces.forEach(function (piece, n) {
    const p = piece.points;
    const r = hash(cx * 13 + n, cz * 17 + n);
    const a = p[5], b = p[7];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const along = Math.atan2(b.x - a.x, b.z - a.z);           // facing along the road
    const sx = -(b.z - a.z) / len, sz = (b.x - a.x) / len;     // sideways
    const side = hash(cx + n, cz * 3) < 0.5 ? -1 : 1;
    const at = function (off) { return { x: p[6].x + sx * off * side, z: p[6].z + sz * off * side }; };
    if (landHeight(p[6].x, p[6].z) < WATER_LEVEL) return;      // not on bridges
    if (r < 0.3) {
      const q = at(1.0);
      addObstacle(makeObstacle("kicker", q.x, q.z, along, roadQuery(q.x, q.z).h + 0.08), group);
    } else if (r < 0.5) {
      const q = at(ROAD_HALF_WIDTH + 0.9);
      addObstacle(makeObstacle("ledge", q.x, q.z, along, standHeight(q.x, q.z)), group);
    } else if (r < 0.65) {
      const q = at(ROAD_HALF_WIDTH + 1.1);
      addObstacle(makeObstacle("rail", q.x, q.z, along, standHeight(q.x, q.z)), group);
    }
    // Sometimes a bike lies by the road, free to ride.
    const bikeId = "bike:" + key + ":" + n;
    if (hash(cx * 7 + n, cz * 11) < 0.3 && !save.bikes[bikeId]) {
      const q = at(-(ROAD_HALF_WIDTH + 1.0));
      addBike({ id: bikeId, x: q.x, z: q.z, angle: along }, group);
    }
    // And now and then a skateboard.
    const boardId = "board:" + key + ":" + n;
    if (hash(cx * 5 + n, cz * 19) < 0.08 && !save.taken.includes(boardId)) {
      const q = at(-(ROAD_HALF_WIDTH + 1.6));
      addBoard({ id: boardId, x: q.x, z: q.z }, group);
    }
  });

  // --- Animals in the fields, the odd hiker along the roads. ---
  if (!inCity(x0 + 16, z0 + 16)) {
    const herd = hash(cx * 29, cz * 31);
    if (herd < 0.55) {
      const kind = ["horse", "cow", "sheep", "sheep", "dog"][Math.floor(hash(cx, cz * 37) * 5)];
      const n = kind === "sheep" ? 3 : kind === "dog" ? 1 : 2;
      const hx = x0 + 6 + hash(cx * 3, cz * 41) * 20, hz = z0 + 6 + hash(cz * 3, cx * 43) * 20;
      for (let k = 0; k < n; k++) {
        const x = hx + (hash(k, cx) - 0.5) * 6, z = hz + (hash(cz, k) - 0.5) * 6;
        if (heightAt(x, z) > WATER_LEVEL + 0.5 && heightAt(x, z) < 12) spawnCreature(kind, x, z, group, key);
      }
    }
    if (localPieces.length && hash(cx * 47, cz * 53) < 0.25) {
      const pt = localPieces[0].points[3];
      const x = pt.x + 3, z = pt.z + 3;
      if (heightAt(x, z) > WATER_LEVEL + 0.5) spawnCreature("person", x, z, group, key);
    }
  }

  // --- Trees and rocks: tried at 60 spots, kept where the land suits them. Not in the city. ---
  const chunkTrees = [];
  const chunkRocks = [];
  for (let i = 0; i < 60; i++) {
    const x = x0 + hash(cx * 61 + i, cz * 37) * CHUNK;
    const z = z0 + hash(cz * 59 + i, cx * 41) * CHUNK;
    const h = heightAt(x, z);
    if (h < WATER_LEVEL + 0.6 || inCity(x, z) || roadQuery(x, z).dist < ROAD_HALF_WIDTH + 4 || railQuery(x, z).dist < 6 || villageNear(x, z) || flatAreaNear(x, z)) continue;
    const forest = noise(x * 0.04 + 7, z * 0.04 + 3);
    if (h > 9 && hash(i, cx + cz) > 0.7) {
      group.add(part(ROCK, "#8b8299", x, h + 0.3, z).rotateY(i));
    } else if (h < 22 && (forest > 0.55 || hash(i, cz) > 0.93)) {
      // Most trees are normal. A few are rare: oak anywhere, willow by the water, maple up high, golden yew almost never.
      const roll = hash(i * 7, cx * 13 + cz);
      let kind = "normal";
      if (roll < 0.004) kind = "yew";
      else if (h > 4 && roll < 0.06) kind = "maple";
      else if (h < 1.6 && roll < 0.3) kind = "willow";
      else if (roll < 0.14) kind = "oak";
      const tree = { id: "t:" + key + ":" + i, kind: kind, x: x, z: z, pine: h > 5 || hash(i, cx) > 0.6, size: 0.8 + hash(i, i) * 0.6, group: null, chunk: group };
      trees.set(tree.id, tree);
      placeTree(tree);
      chunkTrees.push(tree.id);
    }
  }

  // --- Rocks to mine, in the hills: plain stone, copper, and iron higher up. ---
  for (let i = 0; i < 5; i++) {
    const x = x0 + 3 + hash(cx * 71 + i, cz * 3) * 26;
    const z = z0 + 3 + hash(cz * 73 + i, cx * 5) * 26;
    const h = heightAt(x, z);
    if (h < 2.5 || inCity(x, z) || roadQuery(x, z).dist < 6 || railQuery(x, z).dist < 6 || villageNear(x, z) || flatAreaNear(x, z) || hash(i * 3, cx + cz * 7) > 0.5) continue;
    const r = hash(i * 11, cx * 3 + cz);
    const kind = h > 6 && r < 0.4 ? "iron" : r < 0.45 ? "copper" : "stone";
    const rock = { id: "r:" + key + ":" + i, kind: kind, x: x, z: z, group: null, chunk: group, emptyUntil: 0 };
    rocks.set(rock.id, rock);
    placeRock(rock);
    chunkRocks.push(rock.id);
  }

  // --- Now and then a fishing pole left on the shore. ---
  for (let i = 0; i < 6; i++) {
    const x = x0 + hash(cx * 91 + i, cz) * CHUNK, z = z0 + hash(cz * 93 + i, cx) * CHUNK;
    const h = heightAt(x, z);
    const id = "pole:" + key;
    if (h > 0.2 && h < 0.9 && hash(cx * 97, cz * 89) < 0.25 && !save.taken.includes(id)) {
      addBoard({ id: id, item: "pole", x: x, z: z }, group);
      break;
    }
  }

  // --- Worn things: a pothole on a road, a bench beside a main road, a trail post in nature. ---
  const found = [];
  if (localPieces.length && hash(cx, cz * 77) < 0.55) {
    const piece = localPieces[Math.floor(hash(cx * 78, cz) * localPieces.length)];
    const pt = piece.points[4 + Math.floor(hash(cx, cz * 79) * 5)];
    if (landHeight(pt.x, pt.z) > WATER_LEVEL && Math.hypot(pt.x - TOWN.x, pt.z - TOWN.z) > 24) found.push({ type: "pothole", x: pt.x, z: pt.z });
  }
  const mains = localPieces.filter(function (p) { return p.main; });
  if (mains.length && hash(cx * 81, cz) < 0.4 && !inCity(x0 + 16, z0 + 16)) {
    const p = mains[0].points;
    const a = p[5], b = p[7];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const side = hash(cx, cz * 83) < 0.5 ? -1 : 1;
    const ox = -(b.z - a.z) / len * side, oz = (b.x - a.x) / len * side;
    const x = p[6].x + ox * (ROAD_HALF_WIDTH + 1.8), z = p[6].z + oz * (ROAD_HALF_WIDTH + 1.8);
    if (heightAt(x, z) > WATER_LEVEL + 0.3) found.push({ type: "bench", x: x, z: z, turn: Math.atan2(-ox, -oz) });
  }
  if (hash(cx * 3, cz * 5) < 0.45) {
    const x = x0 + 6 + hash(cx, cz * 7) * 20;
    const z = z0 + 6 + hash(cz, cx * 7) * 20;
    if (heightAt(x, z) > WATER_LEVEL + 0.6 && roadQuery(x, z).dist > 8 && !inCity(x, z)) found.push({ type: "post", x: x, z: z });
  }
  const chunkItems = found.map(function (f) {
    const item = { id: f.type + ":" + key, type: f.type, x: f.x, z: f.z, turn: f.turn || 0, group: null };
    items.set(item.id, item);
    placeItem(item, group);
    return item.id;
  });

  scene.add(group);
  chunks.set(key, { group: group, ground: ground, roads: roadMeshes, items: chunkItems, trees: chunkTrees, rocks: chunkRocks });
}

// A road piece becomes a ribbon: two corners per point, left and right of the centre line.
// In the city it gets the brick texture; "UV" numbers tell the texture where each corner is.
function buildRoadPiece(piece, group, key) {
  const p = piece.points;
  const city = inCity(p[6].x, p[6].z);
  const strip = [];
  const uv = [];
  let along = 0;   // distance along the road so far, so the bricks run on without stretching
  const sides = p.map(function (pt, k) {
    const a = p[Math.max(0, k - 1)], b = p[Math.min(p.length - 1, k + 1)];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const sx = -(b.z - a.z) / len * ROAD_HALF_WIDTH, sz = (b.x - a.x) / len * ROAD_HALF_WIDTH;
    if (k > 0) along += Math.hypot(pt.x - p[k - 1].x, pt.z - p[k - 1].z);
    return { lx: pt.x + sx, lz: pt.z + sz, rx: pt.x - sx, rz: pt.z - sz, y: pt.h + 0.08, v: along / 2 };
  });
  const w = ROAD_HALF_WIDTH;   // the texture covers 2 units, so the road is 2 × w / 2 = w copies wide
  for (let k = 0; k < sides.length - 1; k++) {
    const s = sides[k], t = sides[k + 1];
    strip.push(s.lx, s.y, s.lz, s.rx, s.y, s.rz, t.rx, t.y, t.rz);
    strip.push(s.lx, s.y, s.lz, t.rx, t.y, t.rz, t.lx, t.y, t.lz);
    uv.push(0, s.v, w, s.v, w, t.v, 0, s.v, w, t.v, 0, t.v);
    const mx = (p[k].x + p[k + 1].x) / 2, mz = (p[k].z + p[k + 1].z) / 2;
    // Main roads outside the city get a dashed middle line.
    if (piece.main && !city && k % 2 === 0) {
      const dash = part(BOX(0.14, 0.02, 1.0), "#f5dd86", mx, (s.y + t.y) / 2 + 0.02, mz);
      dash.rotation.y = Math.atan2(p[k + 1].x - p[k].x, p[k + 1].z - p[k].z);
      group.add(dash);
    }
    // A bridge: where the land under the road is water, posts go down into it.
    if (k % 3 === 0 && heightAt(mx, mz) < WATER_LEVEL) {
      const deck = (s.y + t.y) / 2;
      const bottom = landHeight(mx, mz);
      [[s.lx, s.lz], [s.rx, s.rz]].forEach(function (c) {
        group.add(part(BOX(0.4, deck - bottom, 0.4), "#6a5d8a", c[0], (deck + bottom) / 2, c[1]));
      });
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(strip, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  const road = new THREE.Mesh(geometry, city ? brickRoad : asphalt);
  road.receiveShadow = true;
  road.userData.chunk = key;
  group.add(road);
  groundMeshes.push(road);
  return road;
}

// (Re)build a tree: standing, or a stump if it's in save.cut. Standing trees can be clicked.
export function placeTree(tree) {
  if (tree.group) { tree.chunk.remove(tree.group); clickables.delete(tree.group); }
  const cut = save.cut.includes(tree.id);
  const kind = TREE_KINDS[tree.kind];
  tree.group = cut ? buildStump() : buildTree(tree.pine, tree.size * (kind.size || 1), kind.crown);
  tree.group.position.set(tree.x, heightAt(tree.x, tree.z), tree.z);
  if (!cut) {
    tree.group.traverse(function (o) { o.userData.thing = { kind: "tree", id: tree.id }; });
    clickables.add(tree.group);
  }
  tree.chunk.add(tree.group);
}

// (Re)build an item's shapes, worn or fixed depending on the save.
export function placeItem(item, parent) {
  parent = parent || (item.group && item.group.parent);
  if (item.group) { if (item.group.parent) item.group.parent.remove(item.group); clickables.delete(item.group); }
  item.group = buildItem(item.type, !save.fixed.includes(item.id));
  const y = item.type === "pothole" ? roadQuery(item.x, item.z).h + 0.08 : heightAt(item.x, item.z);
  item.group.position.set(item.x, y, item.z);
  item.group.rotation.y += item.turn;
  item.group.traverse(function (o) { o.userData.thing = { kind: "item", id: item.id }; });
  clickables.add(item.group);
  if (parent) parent.add(item.group);
}

function removeChunk(key) {
  const chunk = chunks.get(key);
  scene.remove(chunk.group);
  removeChunkObstacles(chunk.group);
  removeChunkCreatures(key);
  bikes.forEach(function (b, id) { if (b.group.parent === chunk.group) { clickables.delete(b.group); bikes.delete(id); } });
  boards.forEach(function (b, id) { if (b.group.parent === chunk.group) { clickables.delete(b.group); boards.delete(id); } });
  chunk.items.forEach(function (id) { clickables.delete(items.get(id).group); items.delete(id); });
  chunk.trees.forEach(function (id) { clickables.delete(trees.get(id).group); trees.delete(id); });
  chunk.rocks.forEach(function (id) { clickables.delete(rocks.get(id).group); rocks.delete(id); });
  // Free memory on the graphics card (shared shapes and materials are kept).
  chunk.ground.geometry.dispose();
  chunk.ground.material.dispose();
  chunk.roads.forEach(function (r) { r.geometry.dispose(); });
  for (let i = groundMeshes.length - 1; i >= 0; i--) {
    if (groundMeshes[i].userData.chunk === key) groundMeshes.splice(i, 1);
  }
  chunks.delete(key);
}

// A slow phone can draw fewer chunks around you (game.js calls this). 3 = the normal 7 × 7 area.
export function setViewRadius(n) { VIEW_RADIUS = n; }

// Make the chunks around (px, pz), remove far ones. Called when you enter a new chunk.
export function updateChunks(px, pz) {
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
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const key = (pcx + dx) + "," + (pcz + dz);
      if (!save.explored.includes(key)) save.explored.push(key);
    }
  }
  store();
}


/* ===== Planted trees =====
   Not part of any chunk: they're your own, kept in save.planted and always in the scene.
   A sapling grows to full size over GROW_TIME, faster with a higher Planting level. */
const planted = [];   // { data (from the save), group }

function growTime() { return Math.max(40, 180 - level("planting") * 15) * 1000; }   // in ms

export function addPlantedTree(data) {
  const group = buildTree(false, 1);
  group.position.set(data.x, heightAt(data.x, data.z), data.z);
  scene.add(group);
  planted.push({ data: data, group: group });
}

export function loadPlantedTrees() { save.planted.forEach(addPlantedTree); }

export function updatePlantedTrees(now) {
  planted.forEach(function (p) {
    const grown = Math.min(1, (now - p.data.at) / growTime());
    const s = 0.2 + smoothstep01(grown) * 0.8;
    p.group.scale.set(s, s, s);
  });
}


/* ===== Bikes and boards lying around =====
   A bike lies on its side until you ride it (F). Bikes you've ridden are saved where you left
   them (save.bikes) and live in the scene itself, not a chunk, so they stay put. */
const BIKE_COLOURS = ["#c8503a", "#3f68b0", "#4a9a5a", "#e0c070", "#8a6a8a"];

export function addBike(rec, parent) {
  rec.colour = rec.colour || BIKE_COLOURS[Math.floor(hash(Math.floor(rec.x), Math.floor(rec.z)) * BIKE_COLOURS.length)];
  rec.group = buildBike(rec.colour);
  layBikeDown(rec);
  rec.group.traverse(function (m) { m.userData.thing = { kind: "bike", id: rec.id }; });
  (parent || scene).add(rec.group);
  clickables.add(rec.group);
  bikes.set(rec.id, rec);
  return rec;
}

// Put a bike down on its side where its record says.
export function layBikeDown(rec) {
  rec.group.position.set(rec.x, standHeight(rec.x, rec.z) + 0.08, rec.z);
  rec.group.rotation.set(0, rec.angle, 1.45);
}

export function loadSavedBikes() {
  Object.keys(save.bikes).forEach(function (id) {
    const b = save.bikes[id];
    addBike({ id: id, x: b.x, z: b.z, angle: b.angle, colour: b.colour }, scene);
  });
}

// Things lying around to pick up: a skateboard, or (item "pole") a fishing pole.
export function addBoard(rec, parent) {
  rec.item = rec.item || "board";
  rec.group = rec.item === "pole" ? buildPole() : buildBoard();
  rec.group.position.set(rec.x, standHeight(rec.x, rec.z), rec.z);
  rec.group.rotation.y = hash(Math.floor(rec.x), 3) * 6;
  rec.group.traverse(function (m) { m.userData.thing = { kind: "board", id: rec.id }; });   // "board" = any pickup
  (parent || scene).add(rec.group);
  clickables.add(rec.group);
  boards.set(rec.id, rec);
}

export function removeBoard(rec) {
  rec.group.parent.remove(rec.group);
  clickables.delete(rec.group);
  boards.delete(rec.id);
}


/* ===== Wagons and things you built: yours, so they're saved and always in the scene ===== */
export function addWagon(data) {
  const group = buildWagon();
  group.traverse(function (m) { m.userData.thing = { kind: "wagon", id: data.id }; });
  scene.add(group);
  clickables.add(group);
  const w = { data: data, group: group };
  wagons.set(data.id, w);
  placeWagon(w);
  return w;
}

export function placeWagon(w) {
  w.group.position.set(w.data.x, standHeight(w.data.x, w.data.z), w.data.z);
  w.group.rotation.y = w.data.angle || 0;
  showWagonLogs(w);
}

export function showWagonLogs(w) {
  const shown = w.data.logs > 0 ? Math.ceil(w.data.logs * 6 / 20) : 0;
  w.group.userData.logs.children.forEach(function (log, i) { log.visible = i < shown; });
}

export function addBuilt(data) {
  const o = makeObstacle(data.type, data.x, data.z, data.angle, standHeight(data.x, data.z), { built: true, id: data.id, owner: "you" });
  addObstacle(o, scene);
  built.set(data.id, o);
  return o;
}

/* ===== Rocks: full or empty (an empty rock refills after a minute; that isn't saved) ===== */
export function placeRock(rock) {
  if (rock.group) { rock.chunk.remove(rock.group); clickables.delete(rock.group); }
  const k = ROCK_KINDS[rock.kind];
  const empty = Date.now() < rock.emptyUntil;
  rock.group = buildRock(empty ? "#5a5660" : k.colour, empty ? null : k.vein);
  rock.group.position.set(rock.x, heightAt(rock.x, rock.z) - 0.2, rock.z);
  rock.group.traverse(function (m) { m.userData.thing = { kind: "rock", id: rock.id }; });
  clickables.add(rock.group);
  rock.chunk.add(rock.group);
}

// Every few seconds: rocks whose minute is up get their ore back.
export function refillRocks() {
  rocks.forEach(function (r) { if (r.emptyUntil && Date.now() >= r.emptyUntil) { r.emptyUntil = 0; placeRock(r); } });
}


/* ===== Campfires ===== */
export function addFire(data) {
  const group = buildFire();
  group.position.set(data.x, standHeight(data.x, data.z), data.z);
  group.traverse(function (m) { m.userData.thing = { kind: "fire", id: data.id }; });
  scene.add(group);
  clickables.add(group);
  fires.set(data.id, { data: data, group: group });
}

// Flames flicker: they change height a little every frame.
export function updateFires(time) {
  fires.forEach(function (f, id) {
    f.group.userData.flames.forEach(function (fl, i) {
      fl.scale.y = 0.8 + Math.sin(time * 9 + i * 2 + id.length) * 0.25;
    });
  });
}

export function loadYourThings() {
  save.fires.forEach(addFire);
  save.wagons.forEach(addWagon);
  save.built.forEach(addBuilt);
  loadSavedBikes();
}
