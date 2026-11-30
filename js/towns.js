/*
  towns.js: villages scattered over the world, and railways with trains.

    Villages    Some road cells get a small village around the middle of the cell, where the roads
                meet: houses along the roads, now and then a church, a few people about. Like
                everything in land.js, "is there a village here?" is a pure calculation, so the
                same village is always in the same place.
    Railways    Straight lines across the world (see railQuery in land.js). Each chunk draws the
                bit of track that runs through it: ballast, sleepers and two rails.
    Trains      A train runs along every railway near you. They aren't stored anywhere: a train's
                place is worked out from the clock, so it is always where it should be.

  This file doesn't import world.js (world.js imports this one), so the few things it needs from
  there (addSolid, spawnCreature) are handed in when buildTowns is called.
*/

import * as THREE from "../vendor/three.module.js";
import {
  WATER_LEVEL, ROAD_HALF_WIDTH, RAIL_HALF_WIDTH, RAIL_EVERY, CELL, OX, OZ,
  hash, inCity, landHeight, mountainMask, roadCell, roadQuery, heightAt, railQuery, railLevel, railLineX, railLineZ,
} from "./land.js";
import { part, BOX, Batch, gableGeometry, windowGlass } from "./shapes.js";

const CHUNK = 32;          // the same as CHUNK in world.js
const VILLAGE_RADIUS = 24; // houses go up to this far from the middle of the cell


/* ===== 1. Where the villages are =====
   Every cell gets a random "score". A cell becomes a village only if its score beats all four of
   its neighbours, so two villages are never next to each other, and about one cell in five
   qualifies. It also needs dry, flat-ish land, at least two roads, and not to be in the old city. */
const villageCache = new Map();
function score(i, j) { return hash(i * 59 + 13, j * 61 + 7); }

export function villageAt(i, j) {
  const key = i + "," + j;
  if (villageCache.has(key)) return villageCache.get(key);
  if (villageCache.size > 500) villageCache.clear();
  let village = null;
  const s = score(i, j);
  if (s > 0.1 && s > score(i - 1, j) && s > score(i + 1, j) && s > score(i, j - 1) && s > score(i, j + 1)) {
    const cell = roadCell(i, j);
    const c = cell.centre;
    if (!inCity(c.x, c.z) && cell.pieces.length >= 2 && landHeight(c.x, c.z) > WATER_LEVEL + 1 &&
        mountainMask(c.x, c.z) < 0.3 && railQuery(c.x, c.z).dist > 9) {
      const houses = makeHouses(cell, s);
      if (houses.length >= 3) village = { i: i, j: j, x: c.x, z: c.z, score: s, houses: houses };
    }
  }
  villageCache.set(key, village);
  return village;
}

// Is (x, z) inside a village? Used to keep wild trees out of the gardens.
export function villageNear(x, z) {
  const ci = Math.floor((x - OX) / CELL), cj = Math.floor((z - OZ) / CELL);
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const v = villageAt(ci + di, cj + dj);
      if (v && Math.hypot(x - v.x, z - v.z) < VILLAGE_RADIUS + 4) return true;
    }
  }
  return false;
}


/* ===== 2. The houses of one village =====
   Same idea as the city's row houses: walk along each road near the middle, and every few
   metres try to put a house on each side, facing the road. A house is dropped if it would sit on
   a road or railway, in water, on a steep slope, or on top of another house. */
const FACADES = ["#d8b878", "#c87850", "#e8dcc0", "#a8c0c8", "#9a4a3a", "#c8a0a0", "#5a7a6a", "#e0c8a0"];
const ROOFS = ["#3a3440", "#5a4a50", "#8a4030", "#4a4a5a"];

function makeHouses(cell, villageScore) {
  const houses = [];
  const c = cell.centre;
  cell.pieces.forEach(function (piece, pi) {
    const p = piece.points;
    [-1, 1].forEach(function (side) {
      let along = 0, next = 0;
      for (let k = 1; k < p.length; k++) {
        along += Math.hypot(p[k].x - p[k - 1].x, p[k].z - p[k - 1].z);
        const toMiddle = Math.hypot(p[k].x - c.x, p[k].z - c.z);
        if (along < next || toMiddle > VILLAGE_RADIUS || toMiddle < 6) continue;
        const seed = hash(cell.i * 31 + k * 7 + side, cell.j * 17 + pi * 5);
        const church = houses.length === 0 && villageScore > 0.6;
        const w = church ? 5.5 : 3.4 + seed * 1.8;                       // frontage
        const d = church ? 9 : 5 + hash(k, cell.i + cell.j) * 2.5;       // depth
        next = along + w + 1.2;
        // Sideways from the road, towards this side (see buildHouses in city.js).
        const a = p[k - 1], b = p[k];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const nx = -(b.z - a.z) / len * side, nz = (b.x - a.x) / len * side;
        const off = ROAD_HALF_WIDTH + 1.6 + d / 2;
        const x = b.x + nx * off, z = b.z + nz * off;
        const angle = Math.atan2(-nx, -nz);   // the front (+z) faces the road
        const ground = footprintHeight(x, z, w, d, angle, houses);
        if (ground === null) continue;
        houses.push({
          x: x, z: z, angle: angle, w: w, d: d, y: ground.low, base: ground.high - ground.low + 0.4, church: church,
          floors: church ? 3 : 1 + Math.floor(hash(k * 3, cell.j + cell.i * 2) * 2.6),
          facade: church ? "#e8dcc0" : FACADES[Math.floor(seed * 97) % FACADES.length],
          roof: ROOFS[Math.floor(seed * 53) % ROOFS.length],
        });
      }
    });
  });
  return houses;
}

// Can a w × d house stand at (x, z)? Returns the lowest and highest ground under it, or null if not.
function footprintHeight(x, z, w, d, angle, others) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  let low = Infinity, high = -Infinity;
  for (let a = -1; a <= 1; a++) {
    for (let b = -1; b <= 1; b++) {
      // A point of the footprint (corners, edge middles, centre), from the house's own directions to the world.
      const px = x + a * (w / 2 + 0.3) * cos + b * (d / 2 + 0.3) * sin;
      const pz = z - a * (w / 2 + 0.3) * sin + b * (d / 2 + 0.3) * cos;
      if (roadQuery(px, pz).dist < ROAD_HALF_WIDTH + 1.0) return null;
      if (railQuery(px, pz).dist < RAIL_HALF_WIDTH + 3.5) return null;
      const h = heightAt(px, pz);
      if (h < WATER_LEVEL + 0.4) return null;
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  }
  if (high - low > 2.6) return null;   // steeper than this and the foundations would show too much
  for (let n = 0; n < others.length; n++) {
    if (Math.hypot(others[n].x - x, others[n].z - z) < (Math.min(w, d) + Math.min(others[n].w, others[n].d)) / 2 + 0.2) return null;
  }
  return { low: low, high: high };
}


/* ===== 3. Building the villages and the track in one chunk =====
   Called by buildChunk in world.js. Returns the meshes it made, so world.js can free them when
   the chunk goes away. A house belongs to the chunk its middle is in, so none is built twice. */
const solidsDone = new Set();   // houses already given a solid (walls you can't walk through): a chunk can be rebuilt

export function buildTowns(cx, cz, group, key, env) {
  const meshes = [];
  const x0 = cx * CHUNK, z0 = cz * CHUNK;
  const walls = new Batch();
  const glass = new Batch();
  const m = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  let count = 0;

  function add(geometry, colour, lx, ly, lz, batch) {
    local.makeTranslation(lx, ly, lz);
    (batch || walls).add(geometry, colour, m.clone().multiply(local));
  }

  // The cells whose village could reach into this chunk.
  for (let j = cz - 2; j <= cz + 3; j++) {
    for (let i = cx - 2; i <= cx + 3; i++) {
      const v = villageAt(i, j);
      if (!v) continue;

      v.houses.forEach(function (h, n) {
        if (h.x < x0 || h.x >= x0 + CHUNK || h.z < z0 || h.z >= z0 + CHUNK) return;
        const wallH = h.floors * 2.5 + (h.church ? 1.5 : 0);
        m.makeRotationY(h.angle).setPosition(h.x, h.y, h.z);
        // The walls go down below the lowest corner (as far as the slope needs), so a house on a slope doesn't hover.
        add(BOX(h.w, wallH + h.base, h.d), h.facade, 0, (wallH - h.base) / 2, 0);
        add(gableGeometry(h.w, h.d, h.w * 0.7), h.roof, 0, wallH, 0);
        add(BOX(0.9, 1.9, 0.08), "#3a2a20", 0, 0.95, h.d / 2 + 0.04);   // front door
        for (let f = 0; f < h.floors; f++) {
          [-h.w / 4, h.w / 4].forEach(function (x) {
            if (f === 0 && x > 0 && !h.church) x = h.w * 0.28;
            add(BOX(0.7, 1.1, 0.06), "#2a2340", x, f * 2.5 + 1.5, h.d / 2 + 0.03, glass);
          });
        }
        if (h.church) {
          // A tower at the back with a pointed spire.
          add(BOX(2.6, wallH + 3 + h.base, 2.6), h.facade, 0, (wallH + 3 - h.base) / 2, -h.d / 2 + 1.3);
          add(new THREE.ConeGeometry(2, 4, 4).rotateY(Math.PI / 4), h.roof, 0, wallH + 3 + 2, -h.d / 2 + 1.3);
        }
        const id = v.i + "," + v.j + ":" + n;
        if (!solidsDone.has(id)) {
          solidsDone.add(id);
          env.addSolid(h.x, h.z, h.w, h.d, h.angle);
        }
        count++;
      });

      // A couple of villagers about, in the chunk the middle of the village is in.
      if (v.x >= x0 && v.x < x0 + CHUNK && v.z >= z0 && v.z < z0 + CHUNK && v.houses.length) {
        const a = v.houses[0];
        env.spawnCreature("person", a.x + Math.sin(a.angle) * (a.d / 2 + 5), a.z + Math.cos(a.angle) * (a.d / 2 + 5), group, key);
        if (v.houses.length > 3) env.spawnCreature("dog", v.x + 4, v.z - 3, group, key);
      }
    }
  }
  if (count) {
    const w = walls.mesh();
    const g = glass.mesh(windowGlass);
    group.add(w, g);
    meshes.push(w, g);
  }

  buildTrack(x0, z0, group, meshes);
  return meshes;
}


/* ===== 4. Track =====
   A line is cut into pieces 2 units long. Each piece sits at the rail height there, tilted to
   follow the slope. Where the land under the track is water, posts go down: a bridge. */
const BALLAST = BOX(2.05, 0.2, 3.0), SLEEPER = BOX(0.3, 0.1, 2.6), RAIL = BOX(2.05, 0.1, 0.1);

function buildTrack(x0, z0, group, meshes) {
  const track = new Batch();
  const m = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  let any = false;

  function piece(geometry, colour, lx, ly, lz) {
    local.makeTranslation(lx, ly, lz);
    track.add(geometry, colour, m.clone().multiply(local));
  }

  // alongX: true for an east–west line (at z = fixed), false for a north–south line (at x = fixed).
  function line(fixed, alongX) {
    const start = alongX ? x0 : z0;
    for (let s = 0; s < CHUNK; s += 2) {
      const t = start + s + 1;                                        // the middle of this piece
      const at = function (u) { return alongX ? railLevel(u, fixed) : railLevel(fixed, u); };
      const pitch = Math.atan2(at(t + 1) - at(t - 1), 2);
      m.makeRotationY(alongX ? 0 : -Math.PI / 2).multiply(new THREE.Matrix4().makeRotationZ(pitch));
      m.setPosition(alongX ? t : fixed, at(t), alongX ? fixed : t);
      piece(BALLAST, "#8a8278", 0, -0.1, 0);
      piece(SLEEPER, "#5a4030", 0, 0.03, 0);
      piece(RAIL, "#b8bcc8", 0, 0.1, 0.72);
      piece(RAIL, "#b8bcc8", 0, 0.1, -0.72);
      any = true;
      // A bridge: posts down to the bottom of the water.
      const bx = alongX ? t : fixed, bz = alongX ? fixed : t;
      if (s % 6 === 0 && landHeight(bx, bz) < WATER_LEVEL) {
        const bottom = landHeight(bx, bz), deck = at(t) - 0.2;
        [-1.3, 1.3].forEach(function (side) {
          group.add(part(BOX(0.4, deck - bottom, 0.4), "#6a5d8a", alongX ? bx : bx + side, (deck + bottom) / 2, alongX ? bz + side : bz));
        });
      }
    }
  }

  // Every line that passes through this chunk (they're 192 units apart, so at most one each way).
  const mz = Math.round(((z0 + CHUNK / 2 - OZ) / CELL - 3) / RAIL_EVERY);
  const mx = Math.round(((x0 + CHUNK / 2 - OX) / CELL - 3) / RAIL_EVERY);
  for (let k = -1; k <= 1; k++) {
    const zr = railLineZ(mz + k), xr = railLineX(mx + k);
    if (zr >= z0 - 2 && zr < z0 + CHUNK + 2) line(zr, true);
    if (xr >= x0 - 2 && xr < x0 + CHUNK + 2) line(xr, false);
  }
  if (any) {
    const mesh = track.mesh();
    group.add(mesh);
    meshes.push(mesh);
  }
}


/* ===== 5. Trains =====
   There are endless railways, so there can't be a train object for each. Instead: for every line
   near you, one train. Its place along the line is  speed × clock  moved by a multiple of PERIOD
   until it's within PERIOD / 2 of you. That's the same as a train every PERIOD units that you
   only ever see one of. When it "jumps", it's 180 units away: beyond the fog, so you never see it. */
export const trainsGroup = new THREE.Group();   // game.js adds this to the scene
const trains = new Map();                      // "e3" / "n-1" → { group, cars }
const PERIOD = 360;
const CAR_LENGTH = 5.6;
const CARS = 4;

function buildTrain(seed) {
  const cars = [];
  const colours = [["#c8503a", "#3a3440"], ["#f5dd86", "#5a4a50"], ["#3f68b0", "#3a3440"], ["#9a4a3a", "#4a4a5a"]];
  const body = colours[Math.floor(seed * 4) % 4];
  for (let n = 0; n < CARS; n++) {
    const car = new THREE.Group();
    car.rotation.order = "YXZ";   // turn to face along the line first, then tilt with the slope
    const loco = n === 0;
    car.add(part(BOX(1.6, 0.3, 4.4), "#2a2635", 0, 0.45, 0));                                 // undercarriage
    car.add(part(BOX(2.4, loco ? 2.3 : 2.1, 5.2), loco ? body[0] : colours[(n + 1) % 4][0], 0, 1.75, 0));
    car.add(part(BOX(2.5, 0.2, 5.3), body[1], 0, loco ? 3 : 2.9, 0));                         // roof
    if (loco) {
      const win = new THREE.Mesh(BOX(1.8, 0.7, 0.05), windowGlass);
      win.position.set(0, 2.3, 2.62);
      car.add(win);
      car.add(part(BOX(0.4, 0.3, 0.1), "#fff4c0", 0.7, 1.2, 2.62));                           // headlights
      car.add(part(BOX(0.4, 0.3, 0.1), "#fff4c0", -0.7, 1.2, 2.62));
    } else {
      [-1, 1].forEach(function (side) {                                                      // a row of windows each side
        for (let w = -1.8; w <= 1.8; w += 1.2) {
          const win = new THREE.Mesh(BOX(0.05, 0.7, 0.8), windowGlass);
          win.position.set(side * 1.21, 2.1, w);
          car.add(win);
        }
      });
    }
    trainsGroup.add(car);
    cars.push(car);
  }
  return { cars: cars };
}

// Put every train in its place. Called every frame with the clock and where you are.
export function updateTrains(time, px, pz) {
  const mz = Math.round(((pz - OZ) / CELL - 3) / RAIL_EVERY);
  const mx = Math.round(((px - OX) / CELL - 3) / RAIL_EVERY);
  const near = new Set();
  for (let k = -1; k <= 1; k++) {
    placeTrain("e" + (mz + k), true, railLineZ(mz + k), px, pz, time, near);
    placeTrain("n" + (mx + k), false, railLineX(mx + k), px, pz, time, near);
  }
  trains.forEach(function (t, key) { t.cars.forEach(function (c) { c.visible = near.has(key); }); });
}

function placeTrain(key, alongX, fixed, px, pz, time, near) {
  const across = Math.abs(alongX ? pz - fixed : px - fixed);
  if (across > 130) return;                       // too far away to see
  near.add(key);
  const seed = hash(key.length * 7 + (alongX ? 1 : 2), parseInt(key.slice(1), 10) * 13 + 5);
  if (!trains.has(key)) trains.set(key, buildTrain(seed));
  const train = trains.get(key);

  const speed = 14 + seed * 10;                   // units per second
  const dir = seed < 0.5 ? 1 : -1;                // which way it goes
  const me = alongX ? px : pz;                    // where you are along the line
  const head = speed * dir * time + seed * PERIOD;
  const a = me + ((((head - me) % PERIOD) + PERIOD * 1.5) % PERIOD) - PERIOD / 2;   // head of the train, within ±PERIOD/2 of you

  const at = function (u) { return alongX ? railLevel(u, fixed) : railLevel(fixed, u); };
  train.cars.forEach(function (car, n) {
    const u = a - dir * n * CAR_LENGTH;           // each car follows the one before
    const ahead = at(u + dir * 2.6), behind = at(u - dir * 2.6);
    car.position.set(alongX ? u : fixed, at(u) + 0.1, alongX ? fixed : u);
    // Face along the line (same turn as creatures: atan2 of the direction).
    car.rotation.y = alongX ? (dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (dir > 0 ? 0 : Math.PI);
    car.rotation.x = -Math.atan2(ahead - behind, 5.2);   // nose up when climbing
  });
}
