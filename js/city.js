/*
  city.js: the old city centre around the start.

    The square      40 × 40 of pale brick around the crossing, with a fountain.
    Shops           a bakery, a tool shop and a bike shop. Walk in through the door: the roof and
                    the front wall disappear so you can see inside (like RuneScape).
    Row houses      narrow, tall houses with pointed gables, built along every street in the city.
                    All of them together are ONE mesh (see Batch in shapes.js), so it stays fast.
    The park        grass, trees and benches west of the square. Plant your quest tree here.
    Skate spots     a ramp and a rail on the square.
    The bike rack   in front of the bike shop: borrow a bike, hook on a wagon.
    The crew        one of our crew, fixing benches round the fountain, forever.

  Positions are written relative to the town centre with L(x, z), so the layout reads like a plan.
*/

import * as THREE from "../vendor/three.module.js";
import { TOWN, CITY_RADIUS, SQUARE_HALF, ROAD_HALF_WIDTH, hash, roadCell, roadQuery, heightAt } from "./land.js";
import {
  part, BOX, buildPerson, buildBike, buildTree, buildItem, swing, brickTexture,
  Batch, gableGeometry, windowGlass,
} from "./shapes.js";
import { scene, clickables, groundMeshes, addSolid } from "./world.js";

const H = TOWN.height;
function L(x, z) { return { x: TOWN.x + x, z: TOWN.z + z }; }

export const shops = [];     // { kind, name, x, z, w, d, hide: [things to hide when you're inside] }
export const ramps = [];     // { x0, x1, z0, z1, h }: rises from x0 to x1 (towards east)
export const rails = [];     // { ax, az, bx, bz, top }: a straight rail from a to b
export const park = { x: L(-32, 12).x, z: L(-32, 12).z, r: 9 };
export const rack = { x: L(6, 13).x, z: L(6, 13).z, bikes: [] };

// Text on a small canvas, used as a texture for shop signs.
function signTexture(text, bg) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = "#f8f0dc";
  g.font = "bold 30px Overpass, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 128, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}


/* ===== The square and the fountain ===== */
function buildSquare() {
  const stone = brickTexture(["#cbbda2", "#bfb093", "#d4c8ae", "#c4b597"], "#8f826d");
  stone.repeat.set(SQUARE_HALF, SQUARE_HALF);   // one copy per 2 units
  const square = new THREE.Mesh(
    new THREE.PlaneGeometry(SQUARE_HALF * 2, SQUARE_HALF * 2).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ map: stone })
  );
  square.position.set(TOWN.x, H + 0.05, TOWN.z);
  square.receiveShadow = true;
  scene.add(square);
  groundMeshes.push(square);

  // Fountain: a round basin, water, a column and a bowl on top.
  const f = L(-11, -11);
  scene.add(part(new THREE.CylinderGeometry(2.6, 2.8, 0.6, 12), "#a89c86", f.x, H + 0.3, f.z));
  scene.add(part(new THREE.CylinderGeometry(2.3, 2.3, 0.1, 12), "#5a9ac8", f.x, H + 0.55, f.z));
  scene.add(part(new THREE.CylinderGeometry(0.3, 0.4, 2, 8), "#a89c86", f.x, H + 1.3, f.z));
  scene.add(part(new THREE.CylinderGeometry(1, 0.5, 0.4, 10), "#a89c86", f.x, H + 2.4, f.z));
  addSolid(f.x, f.z, 5.4, 5.4, 0);
}


/* ===== Shops =====
   Built with the door on the shop's own +z side; turned round (turn = π) for shops facing north.
   Walls are separate pieces with a gap for the door, and each wall is a solid you can't walk
   through, so the only way in is the door. */
function buildShop(o) {
  const c = L(o.lx, o.lz);
  const w = o.w, d = o.d;
  const turn = o.facing === "north" ? Math.PI : 0;
  const shop = new THREE.Group();
  const front = new THREE.Group();   // hidden when you're inside, so you can see in

  shop.add(part(BOX(w, 0.1, d), "#9a7650", 0, 0.05, 0));                           // wooden floor
  shop.add(part(BOX(w, 4, 0.3), o.wall, 0, 2, -d / 2));                            // back wall
  shop.add(part(BOX(0.3, 4, d), o.wall, -w / 2, 2, 0));                            // left wall
  shop.add(part(BOX(0.3, 4, d), o.wall, w / 2, 2, 0));                             // right wall
  const side = (w - 2) / 2;                                                        // front wall either side of the 2-wide door
  front.add(part(BOX(side, 4, 0.3), o.wall, -(1 + side / 2), 2, d / 2));
  front.add(part(BOX(side, 4, 0.3), o.wall, 1 + side / 2, 2, d / 2));
  front.add(part(BOX(2, 1.2, 0.3), o.wall, 0, 3.4, d / 2));                         // above the door
  [-(1 + side / 2), 1 + side / 2].forEach(function (x) {
    const win = new THREE.Mesh(BOX(1.4, 1.2, 0.05), windowGlass);
    win.position.set(x, 1.8, d / 2 + 0.17);
    front.add(win);
  });
  const roof = part(gableGeometry(w + 0.6, d + 0.6, 2.4), o.roof, 0, 4, 0);
  front.add(roof);
  shop.add(front);

  // The sign over the door, and the counter with the shopkeeper behind it.
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), new THREE.MeshBasicMaterial({ map: signTexture(o.name, o.signColour) }));
  sign.position.set(0, 3.4, d / 2 + 0.2);
  shop.add(sign);
  shop.add(part(BOX(w * 0.6, 1, 0.6), "#7a5634", 0, 0.5, -d / 2 + 1.8));
  o.extras(shop, w, d);   // what's on the counter and shelves
  const keeper = buildPerson(o.keeper);
  keeper.group.position.set(0, 0, -d / 2 + 0.9);
  keeper.group.traverse(function (m) { m.userData.thing = { kind: "npc", id: o.kind }; });
  shop.add(keeper.group);
  clickables.add(keeper.group);

  shop.position.set(c.x, H, c.z);
  shop.rotation.y = turn;
  scene.add(shop);

  // Solids, turned the same way as the shop. With turn = π, local (x, z) becomes (−x, −z).
  const s = turn ? -1 : 1;
  function solid(lx, lz, sw, sd) { addSolid(c.x + lx * s, c.z + lz * s, sw, sd, 0); }
  solid(0, -d / 2, w, 0.4);
  solid(-w / 2, 0, 0.4, d);
  solid(w / 2, 0, 0.4, d);
  solid(-(1 + side / 2), d / 2, side, 0.4);
  solid(1 + side / 2, d / 2, side, 0.4);
  solid(0, -d / 2 + 1.8, w * 0.6, 0.6);   // the counter

  shops.push({ kind: o.kind, name: o.name, x: c.x, z: c.z, w: w, d: d, front: front, keeper: keeper });
}


/* ===== Skate spots: a ramp and a rail, in a line, so you can launch off one onto the other ===== */
function buildSkateSpots() {
  // The ramp: a wedge, 3.5 long, 2.4 wide, rising to 1.1 towards the east.
  const a = L(3.8, 7);
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(3.5, 0);
  shape.lineTo(3.5, 1.1);
  shape.lineTo(0, 0);
  const wedge = new THREE.ExtrudeGeometry(shape, { depth: 2.4, bevelEnabled: false }).translate(0, 0, -1.2);
  scene.add(part(wedge, "#8a8494", a.x, H + 0.05, a.z));
  ramps.push({ x0: a.x, x1: a.x + 3.5, z0: a.z - 1.2, z1: a.z + 1.2, h: 1.1 });

  // The rail: a metal bar on three posts, its top 0.8 above the square.
  const r0 = L(9.5, 7), r1 = L(17, 7);
  const top = H + 0.85;
  scene.add(part(BOX(r1.x - r0.x, 0.1, 0.1), "#d0d4dc", (r0.x + r1.x) / 2, top, r0.z));
  [r0.x + 0.3, (r0.x + r1.x) / 2, r1.x - 0.3].forEach(function (x) {
    scene.add(part(BOX(0.08, 0.8, 0.08), "#6a6e78", x, H + 0.45, r0.z));
  });
  rails.push({ ax: r0.x, az: r0.z, bx: r1.x, bz: r1.z, top: top + 0.05 });
}

// How high the ramp lifts you at (x, z): 0 off the ramp, up to its full height at the high end.
export function rampHeight(x, z) {
  for (const r of ramps) {
    if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return r.h * (x - r.x0) / (r.x1 - r.x0);
  }
  return 0;
}


/* ===== The bike rack: three bikes to borrow ===== */
function buildRack() {
  scene.add(part(BOX(0.1, 0.6, 4), "#6a6e78", rack.x, H + 0.3, rack.z));
  ["#c8503a", "#3f68b0", "#4a9a5a"].forEach(function (colour, i) {
    const bike = buildBike(colour);
    bike.position.set(rack.x + 0.6, H, rack.z - 1.4 + i * 1.4);
    bike.rotation.y = Math.PI / 2;
    bike.traverse(function (m) { m.userData.thing = { kind: "rack" }; });
    scene.add(bike);
    clickables.add(bike);
    rack.bikes.push(bike);
  });
}

// Show as many bikes in the rack as are there (one is gone while you ride it).
export function setRackBikes(n) {
  rack.bikes.forEach(function (b, i) { b.visible = i < n; });
}


/* ===== The park: greener grass, a few big trees, benches, a path round ===== */
function buildPark() {
  scene.add(part(new THREE.CylinderGeometry(park.r, park.r, 0.06, 24), "#5f9a48", park.x, H + 0.03, park.z));
  scene.add(part(new THREE.TorusGeometry(park.r - 1.5, 0.5, 3, 24).rotateX(Math.PI / 2).scale(1, 0.1, 1), "#d8c9a6", park.x, H + 0.07, park.z));
  [[-5, -3], [4, -5], [5, 4], [-3, 5]].forEach(function (p, i) {
    const t = buildTree(false, 1.3 + (i % 2) * 0.3);
    t.position.set(park.x + p[0], H, park.z + p[1]);
    scene.add(t);
  });
  [[0, -6.5, 0], [0, 6.5, Math.PI]].forEach(function (b) {
    const bench = buildItem("bench", false);
    bench.position.set(park.x + b[0], H, park.z + b[1]);
    bench.rotation.y = b[2];
    scene.add(bench);
  });
}


/* ===== Row houses along the streets =====
   Walk along every road piece in the city, and every few metres try to put a house on each
   side, with its front facing the street. A house is only built if its whole footprint is off
   the roads, off the square and the park, and not on top of another house (checked with a
   grid of 1 × 1 cells that houses mark as taken). */
const FACADES = ["#d8b878", "#c87850", "#e8dcc0", "#a8c0c8", "#9a4a3a", "#c8a0a0", "#5a7a6a", "#e0c8a0", "#8a6a8a"];
const ROOFS = ["#3a3440", "#5a4a50", "#8a4030", "#4a4a5a"];

function buildHouses() {
  const walls = new Batch();
  const glass = new Batch();
  const taken = new Set();
  const m = new THREE.Matrix4();
  const local = new THREE.Matrix4();
  let n = 0;

  function footprintFree(cx, cz, w, d, angle, mark) {
    const cos = Math.cos(angle), sin = Math.sin(angle);
    const cells = [];
    for (let a = -w / 2; a <= w / 2; a += 1) {
      for (let b = -d / 2; b <= d / 2; b += 1) {
        // A point of the footprint, from the house's own directions to the world.
        const x = cx + a * cos + b * sin;
        const z = cz - a * sin + b * cos;
        const lx = x - TOWN.x, lz = z - TOWN.z;
        if (Math.abs(lx) < SQUARE_HALF + 1.5 && Math.abs(lz) < SQUARE_HALF + 1.5) return false;
        if (Math.hypot(x - park.x, z - park.z) < park.r + 1.5) return false;
        if (Math.hypot(lx, lz) > CITY_RADIUS) return false;
        if (roadQuery(x, z).dist < ROAD_HALF_WIDTH + 1.2) return false;
        const key = Math.floor(x) + "," + Math.floor(z);
        if (taken.has(key)) return false;
        cells.push(key);
      }
    }
    if (mark) cells.forEach(function (k) { taken.add(k); });
    return true;
  }

  function add(geometry, colour, lx, ly, lz, batch) {
    local.makeTranslation(lx, ly, lz);
    (batch || walls).add(geometry, colour, m.clone().multiply(local));
  }

  for (let j = -3; j <= 3; j++) {
    for (let i = -3; i <= 3; i++) {
      roadCell(i, j).pieces.forEach(function (piece, pi) {
        const p = piece.points;
        [-1, 1].forEach(function (side) {
          let next = 2;   // distance along the road where the next house goes
          let along = 0;
          for (let k = 1; k < p.length; k++) {
            along += Math.hypot(p[k].x - p[k - 1].x, p[k].z - p[k - 1].z);
            if (along < next) continue;
            const seed = hash(i * 31 + k * 7 + side, j * 17 + pi * 5);
            const w = 3.6 + seed * 1.6;                 // frontage
            const d = 6 + hash(k, i + j) * 2;           // depth
            next = along + w + 0.1;
            // Sideways from the road, towards this side.
            const a = p[k - 1], b = p[k];
            const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
            const nx = -(b.z - a.z) / len * side, nz = (b.x - a.x) / len * side;
            const off = ROAD_HALF_WIDTH + 1.6 + d / 2;   // road, pavement, then half the house
            const cx = b.x + nx * off, cz = b.z + nz * off;
            const angle = Math.atan2(-nx, -nz);          // the front (+z) faces the road
            if (!footprintFree(cx, cz, w + 0.2, d, angle, false)) continue;
            footprintFree(cx, cz, w + 0.2, d, angle, true);

            const floors = 2 + Math.floor(hash(k * 3, j + i * 2) * 3);
            const wallH = floors * 2.6;
            m.makeRotationY(angle).setPosition(cx, heightAt(cx, cz), cz);
            const facade = FACADES[Math.floor(seed * 97) % FACADES.length];
            add(BOX(w, wallH, d), facade, 0, wallH / 2, 0);
            add(gableGeometry(w, d, w * 0.75), ROOFS[Math.floor(seed * 53) % ROOFS.length], 0, wallH, 0);
            add(BOX(w + 0.1, 0.25, 0.1), "#f0e8d8", 0, wallH, d / 2 + 0.05);   // cornice line
            add(BOX(0.9, 1.9, 0.08), "#3a2a20", 0, 0.95, d / 2 + 0.04);        // front door
            const cols = w > 4.4 ? [-w / 3, 0, w / 3] : [-w / 4, w / 4];
            for (let f = 0; f < floors; f++) {
              cols.forEach(function (x) {
                if (f === 0 && x === 0) return;   // the door's there
                if (f === 0 && cols.length === 2) x *= 1.3;
                add(BOX(0.7, 1.1, 0.06), "#2a2340", x, f * 2.6 + 1.5, d / 2 + 0.03, glass);
              });
            }
            addSolid(cx, cz, w, d, angle);
            n++;
          }
        });
      });
    }
  }
  scene.add(walls.mesh());
  scene.add(glass.mesh(windowGlass));
  return n;
}


/* ===== The crew =====
   One of our crew walks between benches round the fountain. At each one they kneel and hammer
   for a while, it gets fixed, and they move on. The last one wears again meanwhile. That's not
   failure: that's maintenance, and it never stops. */
export const crew = {
  person: null,
  spots: [L(-5, -17), L(-16, -5), L(-17, -17)],
  at: 0,
  state: "working",
  timer: 0,
  benches: [],
};

function buildCrew() {
  crew.person = buildPerson({ body: "#f5dd86", legs: "#3f3a6a", cap: "#b893f3" });
  crew.person.group.traverse(function (o) { o.userData.thing = { kind: "crew" }; });
  scene.add(crew.person.group);
  clickables.add(crew.person.group);
  crew.spots.forEach(function (s, i) {
    const bench = { worn: i !== 1, group: null, spot: s };
    crew.benches.push(bench);
    setCrewBench(bench, bench.worn);
  });
  crew.person.group.position.set(crew.spots[0].x + 1.1, H, crew.spots[0].z);
}

function setCrewBench(bench, worn) {
  if (bench.group) scene.remove(bench.group);
  bench.worn = worn;
  bench.group = buildItem("bench", worn);
  bench.group.position.set(bench.spot.x, H, bench.spot.z);
  scene.add(bench.group);
}

function updateCrew(dt, time) {
  const p = crew.person;
  crew.timer += dt;
  if (crew.state === "working") {
    p.group.position.y = H - 0.25;   // kneeling
    p.armR.rotation.x = -1.2 + Math.sin(time * 10) * 0.6;
    p.group.rotation.y = -Math.PI / 2;
    if (crew.timer > 6) {
      setCrewBench(crew.benches[crew.at], false);
      setCrewBench(crew.benches[(crew.at + crew.spots.length - 1) % crew.spots.length], true);
      crew.at = (crew.at + 1) % crew.spots.length;
      crew.state = "walking";
      crew.timer = 0;
      p.armR.rotation.x = 0;
    }
  } else {
    const dx = crew.spots[crew.at].x + 1.1 - p.group.position.x;
    const dz = crew.spots[crew.at].z - p.group.position.z;
    const dist = Math.hypot(dx, dz);
    p.group.position.y = H;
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
}


/* ===== Build it all, and update it every frame ===== */
export function buildCity() {
  buildSquare();
  buildShop({
    kind: "tools", name: "TOOLS", lx: 12, lz: -14, w: 8, d: 6, facing: "south",
    wall: "#7a8a6a", roof: "#3a3440", signColour: "#3f5a3a",
    keeper: { body: "#5a6a4a", legs: "#2b2440", cap: "#c8503a" },
    extras: function (shop, w, d) {
      // An axe on the counter and a rack of tools on the back wall.
      shop.add(part(BOX(0.1, 0.1, 0.8), "#8a6a4a", 0.6, 1.05, -d / 2 + 1.8));
      shop.add(part(BOX(0.3, 0.2, 0.05), "#b8bcc8", 0.6, 1.05, -d / 2 + 1.45));
      for (let i = 0; i < 4; i++) shop.add(part(BOX(0.08, 1.2, 0.08), "#8a6a4a", -w / 2 + 1 + i * 0.6, 2.2, -d / 2 + 0.25));
    },
  });
  buildShop({
    kind: "bakery", name: "BAKERY", lx: -12, lz: 13, w: 8, d: 6, facing: "north",
    wall: "#e0c8a0", roof: "#8a4030", signColour: "#8a4030",
    keeper: { body: "#f0ece4", legs: "#5a4a50", cap: "#f0ece4", skin: "#c89a74" },
    extras: function (shop, w, d) {
      // Loaves on the counter, and the oven against the back wall.
      for (let i = 0; i < 3; i++) shop.add(part(BOX(0.5, 0.25, 0.3), "#c8904a", -1 + i, 1.12, -d / 2 + 1.8));
      shop.add(part(BOX(2, 2, 1), "#8a4030", w / 2 - 1.4, 1, -d / 2 + 0.7));
      shop.add(part(BOX(0.8, 0.6, 0.05), "#ff9a3a", w / 2 - 1.4, 0.9, -d / 2 + 1.21));
    },
  });
  buildShop({
    kind: "bikes", name: "BIKES", lx: 13, lz: 14, w: 8, d: 6, facing: "north",
    wall: "#a8c0c8", roof: "#4a4a5a", signColour: "#3f68b0",
    keeper: { body: "#3f68b0", legs: "#2b2440", cap: "#f5dd86" },
    extras: function (shop, w, d) {
      const bike = buildBike("#f5dd86");
      bike.position.set(-w / 2 + 1.5, 0.1, 0);
      bike.rotation.y = Math.PI / 2;
      shop.add(bike);
    },
  });
  buildSkateSpots();
  buildRack();
  buildPark();
  buildCrew();
  const houses = buildHouses();
  return houses;
}

// Every frame: the crew works, and a shop you're standing in opens up (roof and front hidden).
export function updateCity(dt, time, px, pz) {
  updateCrew(dt, time);
  shops.forEach(function (s) {
    const inside = Math.abs(px - s.x) < s.w / 2 && Math.abs(pz - s.z) < s.d / 2;
    s.front.visible = !inside;
    swing(s.keeper, time, 0);
    s.keeper.armR.rotation.x = Math.sin(time * 1.5 + s.x) * 0.15;   // a little idle movement
  });
}
