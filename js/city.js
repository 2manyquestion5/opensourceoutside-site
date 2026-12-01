/*
  city.js: the old city centre around the start.

    The square      a 64 × 64 market square of pale brick around the crossing, with a fountain.
    Shops           a bakery, a tool shop and a bike shop round the middle, and along the north and
                    south edges a cafe, a florist, a bookshop, a cheese shop, a grocer and the Open
                    Source Outside shop and workshop. Walk in through the door: the roof and the
                    front wall disappear so you can see inside (like RuneScape).
    Market stalls   eight stalls with striped awnings down the east and west sides of the square.
    Row houses      narrow, tall houses with pointed gables, built along every street in the city.
                    All of them together are ONE mesh (see Batch in shapes.js), so it stays fast.
    The park        grass, trees and benches west of the square. Plant your quest tree here.
    Skate spots     a kicker, a rail, a fun box and a ledge on the square (see obstacles.js).
    Street life     bikes lying on the square, a board by your feet, people walking about.
    The crew        one of our crew, fixing benches round the fountain, forever.

  Positions are written relative to the town centre with L(x, z), so the layout reads like a plan.
*/

import * as THREE from "../vendor/three.module.js";
import { TOWN, CITY_RADIUS, SQUARE_HALF, ROAD_HALF_WIDTH, hash, roadCell, roadQuery, railQuery, heightAt } from "./land.js";
import {
  part, BOX, buildPerson, buildBike, buildTree, buildItem, swing, brickTexture,
  Batch, gableGeometry, windowGlass,
} from "./shapes.js";
import { scene, clickables, groundMeshes, addSolid, addBike, addBoard } from "./world.js";
import { makeObstacle, addObstacle } from "./obstacles.js";
import { spawnCreature } from "./creatures.js";
import { save } from "./state.js";
import { YARD } from "./osos.js";
import { SKATEPARK, buildProps } from "./props.js";

const H = TOWN.height;
function L(x, z) { return { x: TOWN.x + x, z: TOWN.z + z }; }

export const shops = [];     // { kind, name, x, z, w, d, hide: [things to hide when you're inside] }
export const park = { x: L(-47, 12).x, z: L(-47, 12).z, r: 9 };   // just west of the (bigger) square

// Text on a small canvas, used as a texture for shop signs.
function signTexture(text, bg, wide) {
  const c = document.createElement("canvas");
  const w = wide ? 640 : 256;   // a wide sign is for long names like OPEN SOURCE OUTSIDE
  c.width = w;
  c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = bg;
  g.fillRect(0, 0, w, 64);
  g.fillStyle = "#f8f0dc";
  g.font = "bold 30px Overpass, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, w / 2, 34);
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
  if (o.backDoor) {   // a back door, 2 wide, at x = 5: it leads to the work yard
    shop.add(part(BOX(w / 2 + 5 - 1, 4, 0.3), o.wall, (-w / 2 + 4) / 2, 2, -d / 2));
    shop.add(part(BOX(w / 2 - 6, 4, 0.3), o.wall, (6 + w / 2) / 2, 2, -d / 2));
    shop.add(part(BOX(2, 1.2, 0.3), o.wall, 5, 3.4, -d / 2));
  } else {
    shop.add(part(BOX(w, 4, 0.3), o.wall, 0, 2, -d / 2));                          // back wall
  }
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
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(o.wideSign ? 6.5 : 2.6, 0.65), new THREE.MeshBasicMaterial({ map: signTexture(o.name, o.signColour, o.wideSign) }));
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
  if (o.backDoor) { solid((-w / 2 + 4) / 2, -d / 2, w / 2 + 4, 0.4); solid((6 + w / 2) / 2, -d / 2, w / 2 - 6, 0.4); } else solid(0, -d / 2, w, 0.4);
  solid(-w / 2, 0, 0.4, d);
  solid(w / 2, 0, 0.4, d);
  solid(-(1 + side / 2), d / 2, side, 0.4);
  solid(1 + side / 2, d / 2, side, 0.4);
  solid(0, -d / 2 + 1.8, w * 0.6, 0.6);   // the counter

  shops.push({ kind: o.kind, name: o.name, x: c.x, z: c.z, w: w, d: d, front: front, keeper: keeper });
}


/* ===== Skate spots on the square =====
   A kicker and a rail in a line (launch off one onto the other), a fun box and a ledge. */
function buildSkateSpots() {
  const y = H + 0.05;
  [["kicker", 5.5, 7, 3.5], ["rail", 13.5, 7, 7.5], ["funbox", 10, -5, 6], ["ledge", -8, 6, 4]].forEach(function (s) {
    const c = L(s[1], s[2]);
    addObstacle(makeObstacle(s[0], c.x, c.z, Math.PI / 2, y, { l: s[3], owner: "city" }), scene);
  });
}

// Bikes on the square, a board for you to pick up, and people out and about.
function buildStreetLife() {
  [[6, 11], [6, 13], [6, 15]].forEach(function (p, i) {
    const id = "bike:city:" + i;
    if (save.bikes[id]) return;   // you've moved it: it's loaded from the save instead
    const c = L(p[0], p[1]);
    addBike({ id: id, x: c.x, z: c.z, angle: Math.PI / 2 }, scene);
  });
  if (!save.taken.includes("board:start")) {
    const c = L(3.5, 8.5);
    addBoard({ id: "board:start", x: c.x, z: c.z }, scene);
  }
  [[-6, -8], [8, 4], [-14, 8], [14, -8], [-4, 17], [4, -18], [-30, 8], [-40, 16], [0, 36], [36, -14], [-36, -14], [-10, -6],
    [20, -8], [-20, 0], [0, -17], [0, 22], [20, 20], [-20, -20], [22, 0], [-22, 6]]
    .forEach(function (p) { const c = L(p[0], p[1]); spawnCreature("person", c.x, c.z, scene); });
  const d = L(-42, 14);
  spawnCreature("dog", d.x, d.z, scene);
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
        if (Math.abs(x - YARD.x) < YARD.w / 2 + 3 && Math.abs(z - YARD.z) < YARD.d / 2 + 3) return false;   // the OSOS work yard
        if (Math.abs(x - SKATEPARK.x) < SKATEPARK.w / 2 + 3 && Math.abs(z - SKATEPARK.z) < SKATEPARK.d / 2 + 3) return false;   // the skate park
        if (Math.hypot(lx, lz) > CITY_RADIUS) return false;
        if (roadQuery(x, z).dist < ROAD_HALF_WIDTH + 1.2) return false;
        if (railQuery(x, z).dist < 9) return false;   // the city is bigger now and reaches the railway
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


/* ===== Market stalls =====
   A table, four poles, and a striped awning in two colours, with the stallholder behind it. Built
   facing +z and then turned (`rot`) to face the middle of the square. Click the stallholder to
   talk (what they say is in actions.js, under their id). */
function buildStall(o) {
  const c = L(o.lx, o.lz);
  const g = new THREE.Group();
  g.add(part(BOX(3, 0.9, 1.2), "#8a6a4a", 0, 0.45, 0));                                   // the table
  [[-1.45, -0.85], [1.45, -0.85], [-1.45, 0.85], [1.45, 0.85]].forEach(function (p) {
    g.add(part(BOX(0.1, 2.6, 0.1), "#5a4630", p[0], 1.3, p[1]));                            // poles
  });
  for (let i = 0; i < 6; i++) {                                                             // the awning: stripes, sloping to the front
    const stripe = part(BOX(0.5, 0.08, 2.3), o.awning[i % 2], -1.25 + i * 0.5, 2.7, 0);
    stripe.rotation.x = 0.12;
    g.add(stripe);
  }
  o.goods.forEach(function (colour, i) {                                                    // things for sale, in a row on the table
    g.add(part(BOX(0.4, 0.25, 0.35), colour, -1.1 + i * 0.55, 1.03, 0.1));
  });
  const keeper = buildPerson(o.keeper);
  keeper.group.position.set(0, 0, -0.95);
  keeper.group.traverse(function (m) { m.userData.thing = { kind: "npc", id: o.id }; });
  g.add(keeper.group);
  clickables.add(keeper.group);
  g.position.set(c.x, H, c.z);
  g.rotation.y = o.rot;
  scene.add(g);
  addSolid(c.x, c.z, 3.2, 1.4, o.rot);                                                      // the table: you walk round it
  shops.push({ kind: o.id, name: o.name, x: c.x, z: c.z, w: 0, d: 0, front: { visible: true }, keeper: keeper, stall: true });
}

// Four stalls down each side of the square: the east side faces west, the west side faces east.
// (Turning a group by θ points its front, +z, at (sin θ, cos θ).)
function buildMarket() {
  const looks = [
    { body: "#c8503a", legs: "#2b2440", cap: "#f0ece4" }, { body: "#4a9a5a", legs: "#3a3440", cap: "#e0c070", skin: "#a8724c" },
    { body: "#3f68b0", legs: "#5a4a50", cap: "#f5dd86" }, { body: "#8a6a8a", legs: "#2b2440", cap: "#4a4a5a", skin: "#6a4a32" },
  ];
  [
    ["honey",  "Honey",  27, -15, -Math.PI / 2, ["#f5c542", "#f0ece4"], ["#e0a020", "#e8b030", "#f5c542", "#e0a020"]],
    ["fish",   "Fish",   27, -5,  -Math.PI / 2, ["#3f68b0", "#f0ece4"], ["#b8bcc8", "#9aa4b8", "#b8bcc8", "#8a94a8"]],
    ["apples", "Apples", 27, 5,   -Math.PI / 2, ["#c8503a", "#f0ece4"], ["#c8503a", "#d85a40", "#7aa84a", "#c8503a"]],
    ["crafts", "Crafts", 27, 15,  -Math.PI / 2, ["#8a6a8a", "#f5dd86"], ["#8a6a4a", "#c89a74", "#5a7a6a", "#a8c0c8"]],
    ["eggs",   "Eggs",   -27, -15, Math.PI / 2, ["#4a9a5a", "#f0ece4"], ["#f0e8d0", "#e8dcc0", "#f0e8d0", "#c8a878"]],
    ["spices", "Spices", -27, -5,  Math.PI / 2, ["#e0503a", "#f5dd86"], ["#c8503a", "#e0a020", "#8a4030", "#5a7a2a"]],
    ["tea",    "Tea",    -27, 5,   Math.PI / 2, ["#5a7a6a", "#f0ece4"], ["#5a7a6a", "#8a4030", "#c8b890", "#3a5a4a"]],
    ["second", "Second-hand", -27, 15, Math.PI / 2, ["#3a3440", "#e0c070"], ["#8a6a8a", "#a8c0c8", "#c8503a", "#e0c070"]],
  ].forEach(function (st, i) {
    buildStall({ id: "stall:" + st[0], name: st[1], lx: st[2], lz: st[3], rot: st[4], awning: st[5], goods: st[6], keeper: looks[i % looks.length] });
  });
}


/* ===== Open Source Outside: the shop and workshop =====
   The big building on the north side of the square. Inside: the counter, a workbench with tools
   (open tools), a map table (open data) and a little server rack (your own servers). Click the
   person at the counter, the bench, the map table or the rack to find out about each. What they
   say is in actions.js, under the ids "oso", "oso-tools", "oso-data" and "oso-servers". */
function ossInterior(shop, w, d) {
  function info(group, id) {   // make a prop clickable: it opens the dialog for `id`
    group.traverse(function (m) { m.userData.thing = { kind: "npc", id: id }; });
    shop.add(group);
    clickables.add(group);
  }
  // Shelves of boxes on the back wall, in the brand's purple and yellow.
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 6; i++) {   // (the 7th spot is the back door)
      shop.add(part(BOX(0.7, 0.5, 0.4), (i + row) % 2 ? "#5a3fa0" : "#f5dd86", -5.2 + i * 1.7, 1.4 + row * 0.9, -d / 2 + 0.45));
    }
  }
  // The workbench in the back left corner, with tools hung above it.
  const bench = new THREE.Group();
  bench.add(part(BOX(4, 0.9, 1.2), "#7a5634", 0, 0.45, 0));
  bench.add(part(BOX(4.1, 0.1, 1.3), "#a8743a", 0, 0.95, 0));
  [-1.4, -0.6, 0.2, 1.0, 1.6].forEach(function (x, i) {
    bench.add(part(BOX(0.08, 0.9, 0.08), "#8a6a4a", x, 1.7, -0.55));
    bench.add(part(BOX(0.35, 0.18, 0.06), i % 2 ? "#b8bcc8" : "#c8503a", x, 2.2, -0.55));
  });
  bench.position.set(-w / 2 + 1.0, 0, 1.5);
  bench.rotation.y = Math.PI / 2;    // along the left wall, with the tools on the wall side
  info(bench, "oso-tools");
  // The map table in the middle: a green map with a river and roads on it.
  const table = new THREE.Group();
  table.add(part(BOX(3.6, 0.9, 2.2), "#6a5a8a", 0, 0.45, 0));
  table.add(part(BOX(3.4, 0.06, 2), "#5f9a48", 0, 0.93, 0));
  table.add(part(BOX(3.4, 0.07, 0.35), "#2f5d84", 0, 0.95, 0.3));
  table.add(part(BOX(0.3, 0.08, 2), "#3a3150", -0.8, 0.96, 0));
  table.add(part(BOX(3.4, 0.08, 0.25), "#3a3150", 0, 0.96, -0.5));
  table.add(part(BOX(0.25, 0.3, 0.25), "#e0503a", 0.9, 1.1, -0.2));   // a pin
  table.position.set(-1.5, 0, 1.4);
  info(table, "oso-data");
  // The server rack against the right wall: stacked boxes with little green lights.
  const rack = new THREE.Group();
  rack.add(part(BOX(1.1, 2.2, 0.9), "#2a2340", 0, 1.1, 0));
  for (let i = 0; i < 5; i++) {
    rack.add(part(BOX(0.9, 0.3, 0.05), "#3a3150", 0, 0.35 + i * 0.4, 0.46));
    rack.add(part(BOX(0.1, 0.1, 0.05), i % 2 ? "#58d68d" : "#f5dd86", 0.3, 0.35 + i * 0.4, 0.5));
  }
  rack.position.set(w / 2 - 1.4, 0, 1.5);
  rack.rotation.y = -Math.PI / 2;
  info(rack, "oso-servers");
  // A small notice board by the door.
  shop.add(part(BOX(1.6, 1.2, 0.08), "#f0ece4", w / 2 - 1.4, 1.6, d / 2 - 0.3));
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
  // --- The Open Source Outside shop, in the middle of the north side (door facing the square) ---
  buildShop({
    kind: "oso", name: "OPEN SOURCE OUTSIDE", wideSign: true, lx: 0, lz: -26, w: 16, d: 10, facing: "south",
    wall: "#6a5a8a", roof: "#3a2f5a", signColour: "#5a3fa0",
    keeper: { body: "#f5dd86", legs: "#3f3a6a", cap: "#b893f3" },
    extras: ossInterior, backDoor: true,
  });
  // The bench, map table and rack inside are solid too, so you walk round them. Each is
  // [x, z, width, depth] from the shop's middle (the shop faces south, so nothing is turned). The
  // shop is 16 wide and 10 deep, which is where the numbers come from (see ossInterior).
  [[-7, 1.5, 1.2, 4], [-1.5, 1.4, 3.6, 2.2], [6.6, 1.5, 0.9, 1.1]].forEach(function (b) {
    const c = L(b[0], -26 + b[1]);
    addSolid(c.x, c.z, b[2], b[3], 0);
  });
  // --- Other shops round the square: north row facing south, south row facing north ---
  [
    ["cafe",    "CAFE",    -20, -27, "south", "#c89a74", "#5a3a2a", "#6a4a32", { body: "#8a4030", legs: "#2b2440", cap: "#f0ece4" }, ["#f0ece4", "#8a4030", "#f0ece4"]],
    ["flowers", "FLOWERS", 20,  -27, "south", "#c8a0a0", "#4a4a5a", "#8a4a6a", { body: "#4a9a5a", legs: "#3a3440", cap: "#e0c8a0", skin: "#c89a74" }, ["#e0503a", "#f5dd86", "#c878d8"]],
    ["books",   "BOOKS",   -22, 27,  "north", "#8a6a8a", "#3a3440", "#5a3fa0", { body: "#3f68b0", legs: "#2b2440", cap: "#3a3440" }, ["#5a3fa0", "#c8503a", "#3f68b0"]],
    ["cheese",  "CHEESE",  0,   27,  "north", "#e0c070", "#8a4030", "#c89a20", { body: "#f0ece4", legs: "#5a4a50", cap: "#e0c070", skin: "#a8724c" }, ["#f5c542", "#e8b030", "#f5c542"]],
    ["grocer",  "GROCER",  22,  27,  "north", "#a8c8a0", "#3a5a3a", "#3f6a3a", { body: "#c8503a", legs: "#3f3a6a", cap: "#4a9a5a" }, ["#c8503a", "#7aa84a", "#e0a020"]],
  ].forEach(function (sp) {
    buildShop({
      kind: sp[0], name: sp[1], lx: sp[2], lz: sp[3], w: 8, d: 6, facing: sp[4],
      wall: sp[5], roof: sp[6], signColour: sp[7], keeper: sp[8],
      extras: function (shop, w, d) {
        // Goods on the counter: three little boxes, and a shelf along the back wall.
        sp[9].forEach(function (colour, i) { shop.add(part(BOX(0.5, 0.3, 0.35), colour, -0.8 + i * 0.8, 1.15, -d / 2 + 1.8)); });
        for (let i = 0; i < 5; i++) shop.add(part(BOX(0.7, 0.4, 0.3), sp[9][i % 3], -w / 2 + 1.2 + i * 1.3, 1.8, -d / 2 + 0.4));
      },
    });
  });
  buildMarket();
  buildSkateSpots();
  buildStreetLife();
  buildPark();
  buildCrew();
  buildProps();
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
