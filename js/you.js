/*
  you.js: you, and how you move. Also the camera that follows you.

  MOMENTUM. You have a speed (vx, vz) that stays between frames. Keys or a click give you a
  direction; each way of moving then has three numbers:
    top speed   how fast you can go
    push        how quickly you reach that speed (and how quickly you can turn)
    friction    how quickly you slow down when you stop pushing
  Walking: quick push, strong friction, so it feels direct. Board and bike: slow push, little
  friction, so you roll on. In the air nothing pushes or brakes: you keep your speed.

  Ways of moving:
    walk     Shift to run
    board    B, if you have a board in your backpack
    riding   F next to a bike, a person or an animal (you.mount). Their numbers are in
             creatures.js (MOUNTS). F again to get off; they stay where you leave them.
    flyers   F or click a hot air balloon or a little plane to get in. Space climbs, Shift drops,
             no key drifts down (flyAircraft). F gets you off once you're back on the ground.

  Ground: the land, plus whatever obstacle you're on (obstacles.js). When the ground suddenly
  drops away under you (the end of a kicker, the edge of a ledge), you fly off it, launched by
  the obstacle's "lip". A quarter pipe sends you straight up, and you come back down facing out.

  Jumps: "air" = how high you are above the ground, "vy" = how fast you're going up. Gravity
  takes vy down every frame. Tricks are the board or the bike spinning while you're in the air.
  Grinding: falling onto a rail or ledge on the board, moving along it, locks you onto it.
*/

import * as THREE from "../vendor/three.module.js";
import { WATER_LEVEL, ROAD_HALF_WIDTH, TOWN, SQUARE_HALF, roadQuery, onRail, heightAt, standHeight, surfaceAt } from "./land.js";
import { buildPerson, buildBoard, swing } from "./shapes.js";
import { scene, blocked, layBikeDown } from "./world.js";
import { obstacleSurface, obstaclesNear, atQuarterTop } from "./obstacles.js";
import { MOUNTS, animateCreature } from "./creatures.js";
import { save, store, has, level, gainXp, trickleXp } from "./state.js";
import { ui } from "./ui.js";

const GRAVITY = 18;
const SPIN_SPEED = 8;      // radians a second while you hold left or right in the air: a 360 takes about 0.8 s
const SPIN_SLACK = 0.9;    // how far off a half turn you can land and still count it (about 50 degrees)

export const you = {
  person: null, board: null,
  x: TOWN.x + 2, z: TOWN.z + 9,   // start on the square, south of the crossing
  vx: 0, vz: 0,
  heading: Math.PI,
  mode: "walk",         // "walk", "board" or "ride"
  mount: null,          // what you're riding: { kind, thing } (thing = a bike or a creature)
  wagon: null,          // the wagon hooked on behind you, or null
  running: false,
  energy: 100,
  swimming: false,
  air: 0, vy: 0, airTime: 0, airDuration: 1,
  chute: false,         // floating down under a parachute (after bailing out of a flyer)
  roll: null,           // a plane's barrel roll: 0 to 1 while it's going, null when not
  trick: null,
  spin: 0,              // how far you've turned round in the air, in radians (3.14 = a 180, 6.28 = a 360)
  spinShown: 0,         // the spin already put on the body this frame (see placeBody)
  grind: null,          // the obstacle you're grinding, or null
  lastGround: 0, lastOn: null,
  qpReturn: null,       // after a quarter pipe: the speed you'll land with, going back out
  target: null, goingTo: null, stopAt: 0.2,
  busy: null,
  warnedGrass: false,
};

export const held = new Set();   // keys held down right now

// The touch joystick (js/touch.js moves it). x: -1 left to 1 right, y: -1 up (forward) to 1 down.
// Both are 0 when nobody is touching it. Keys and the stick can both steer: the stick wins if it is pushed.
export const stick = { x: 0, y: 0 };
function stickPower() { return Math.min(1, Math.hypot(stick.x, stick.y)); }
const STICK_DEAD = 0.15;   // a tiny push is just a shaky thumb

export function buildYou() {
  you.person = buildPerson({ body: "#2f8a9a", legs: "#2b2440", cap: "#3f3560" });
  you.board = buildBoard();
  you.board.position.y = -0.18;
  you.board.visible = false;
  you.person.group.add(you.board);
  // A parachute: a half sphere above your head, shown only while you're floating down.
  you.person.canopy = new THREE.Mesh(
    new THREE.SphereGeometry(1.6, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: "#f5dd86", side: THREE.DoubleSide })
  );
  you.person.canopy.position.y = 2.6;
  you.person.canopy.visible = false;
  you.person.group.add(you.person.canopy);
  scene.add(you.person.group);
}

export function setMode(mode) {
  if (mode === "board" && !has("board")) { ui.toast("You don't have a board. Look around, there's one on the square."); return; }
  you.mode = mode;
  you.board.visible = mode === "board";
  ui.refresh();
}


/* ===== Getting on and off ===== */
export function mount(kind, thing) {
  if (you.mode === "board") setMode("walk");
  you.mode = "ride";
  you.mount = { kind: kind, thing: thing, stats: MOUNTS[kind] };
  // Out of its chunk and into the scene itself, so it stays with you wherever you go.
  scene.attach(thing.group);
  if (kind === "bike") {
    thing.group.rotation.set(0, you.heading, 0);
  } else {
    thing.ridden = true;
    thing.parent = scene;
    thing.chunkKey = null;
    you.heading = thing.heading;
  }
  you.x = thing.x;
  you.z = thing.z;
  you.vx = 0; you.vz = 0;
  you.spin = 0;
  you.chute = false;
  you.person.canopy.visible = false;
  ui.toast(kind === "person" ? "Piggyback! F to hop off." : "On the " + MOUNTS[kind].name + ". F to get off.");
  ui.refresh();
}

// Get off. `bail` true means jumping out of a flyer in the air: you keep your height and float
// down under a parachute, and the flyer comes down by itself (see sky.js).
export function dismount(bail) {
  const m = you.mount;
  if (!m) return;
  if (you.wagon) unhookWagon();
  const t = m.thing;
  t.x = you.x;
  t.z = you.z;
  if (m.kind === "bike") {
    t.angle = you.heading;
    layBikeDown(t);
    save.bikes[t.id] = { x: t.x, z: t.z, angle: t.angle, colour: t.colour };
    store();
  } else if (m.stats.fly) {
    // A flyer stays where it landed, facing the way you got off.
    t.ridden = false;
    t.heading = you.heading;
    t.alt = bail ? you.air : 0;   // height it's at; sky.js brings it down to the ground
    t.npc = false;                // the pilot has gone: it's yours to leave where it lands
    t.group.rotation.set(0, you.heading, 0);
  } else {
    t.ridden = false;
    t.heading = you.heading;
    t.home = { x: t.x, z: t.z };   // it wanders around where you left it
    t.wait = 2;
    animateCreature(t, 0, 0);
  }
  // Step off to the side.
  const sx = Math.cos(you.heading) * 1.2, sz = -Math.sin(you.heading) * 1.2;
  if (!blocked(you.x + sx, you.z + sz, 0.35)) { you.x += sx; you.z += sz; }
  you.mount = null;
  you.mode = "walk";
  you.roll = null;
  you.spin = 0;
  if (bail) {
    // Keep your height and speed, and float down under the parachute.
    you.chute = true;
    you.person.canopy.visible = true;
    ui.toast("Parachute!");
  } else {
    you.air = 0; you.vy = 0; you.trick = null;
    you.vx = 0; you.vz = 0;
  }
  ui.refresh();
}

export function hookWagon(w) {
  you.wagon = w;
  ui.toast("Wagon hooked on. New logs go in it first.");
  ui.refresh();
}

export function unhookWagon() {
  const w = you.wagon;
  if (!w) return;
  w.data.x = w.group.position.x;
  w.data.z = w.group.position.z;
  w.data.angle = w.group.rotation.y;
  you.wagon = null;
  store();
  ui.refresh();
}


/* ===== Jumping ===== */
export function jump() {
  if (you.swimming || you.busy) return;
  if (isFlying()) return;   // a flyer climbs while you hold Space (see flyAircraft)
  if (you.grind) {
    you.grind = null;
    you.vy = 5;
    you.trick = "kickflip";
    startAir();
    return;
  }
  if (you.air > 0) return;
  const speed = Math.hypot(you.vx, you.vz);
  if (you.mode === "board") { you.vy = 6.5 + level("skating") * 0.05 + (part("oak_deck") ? 1.5 : 0); you.trick = "kickflip"; }
  else if (you.mode === "ride") {
    const s = you.mount.stats;
    you.vy = s.jump + (you.mount.kind === "bike" ? level("biking") * 0.05 : level("animals") * 0.05);
    you.trick = you.mount.kind === "bike" ? (speed > 4 && !you.wagon ? "tailwhip" : "bunny hop") : s.trick;
  } else { you.vy = 5.5; you.trick = null; }
  you.air = 0.001;
  startAir();
}

function startAir() {
  you.spin = 0;   // every take-off starts facing the way you're going
  you.airTime = 0;
  you.airDuration = Math.max(0.3, 2 * you.vy / GRAVITY);   // how long until you're down again
}


/* ===== The ground ===== */
// The ground under (x, z): the land, the square's paving, or the top of an obstacle.
function groundAt(x, z) {
  let y = standHeight(x, z);
  if (Math.abs(x - TOWN.x) < SQUARE_HALF && Math.abs(z - TOWN.z) < SQUARE_HALF) y = Math.max(y, TOWN.height + 0.05);
  const top = obstacleSurface(x, z);
  if (top && top.y > y) return { y: top.y, on: top.o };
  return { y: y, on: null };
}

// Which way the keys (or a click target) want you to go, as a direction of length 0 or 1.
function wantedDirection(camYaw) {
  // The stick: its direction is relative to the camera, like W A S D. `power` (0 to 1) is how hard
  // it is pushed, so a small push walks slowly and a full push goes at full speed.
  if (stickPower() > STICK_DEAD) {
    you.target = null;
    you.goingTo = null;
    const forward = -stick.y, right = stick.x;
    const x = -Math.sin(camYaw) * forward + Math.cos(camYaw) * right;
    const z = -Math.cos(camYaw) * forward - Math.sin(camYaw) * right;
    const len = Math.hypot(x, z);
    return { x: x / len, z: z / len, power: stickPower() };
  }
  const forward = (held.has("w") || held.has("arrowup") ? 1 : 0) - (held.has("s") || held.has("arrowdown") ? 1 : 0);
  const right = (held.has("d") || held.has("arrowright") ? 1 : 0) - (held.has("a") || held.has("arrowleft") ? 1 : 0);
  if (forward || right) {
    you.target = null;
    you.goingTo = null;
    const x = -Math.sin(camYaw) * forward + Math.cos(camYaw) * right;
    const z = -Math.cos(camYaw) * forward - Math.sin(camYaw) * right;
    const len = Math.hypot(x, z);
    return { x: x / len, z: z / len };
  }
  if (you.target) {
    const dx = you.target.x - you.x, dz = you.target.z - you.z;
    const dist = Math.hypot(dx, dz);
    if (dist < you.stopAt) {
      you.target = null;
      return { x: 0, z: 0, arrived: true };
    }
    return { x: dx / dist, z: dz / dist };
  }
  return { x: 0, z: 0 };
}

function wantsToMove() {
  return stickPower() > STICK_DEAD || ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].some(function (k) { return held.has(k); });
}

// Is this part fitted to your board? (Board parts: see items.js.)
function part(name) { return save.boardParts.includes(name); }

// The three numbers for how you're moving right now (see the top of this file).
function handling(depth) {
  let top, push, friction;
  if (you.mode === "board") {
    // The ground never slows you down: grass, mountains, roads and skate parks are all the same.
    // Bearings add speed, trucks make you turn sharper.
    top = 9 + level("skating") * 0.25 + (part("bearings") ? 3 : 0);
    push = 7 + (part("trucks") ? 3 : 0);
    friction = 0.7;
  } else if (you.mode === "ride") {
    const s = you.mount.stats;
    const bike = you.mount.kind === "bike";
    // Levels help: biking on a bike, animals on animals and people, flying in the air.
    const skillBonus = bike ? level("biking") * 0.3 : s.fly ? level("flying") * 0.15 : level("animals") * 0.1;
    top = s.top + skillBonus;   // (s.grass in creatures.js is no longer used)
    if (you.wagon) top *= 0.8;
    push = s.push;
    friction = s.friction;
  } else {
    top = you.running ? 8 : 4.5;
    push = 30;
    friction = 18;
  }
  if (you.swimming) { top = 2.2; push = 6; friction = 4; }
  // Wading slows you down. A flyer is over the water, not in it, so it keeps its speed.
  else if (depth > 0.2 && !(you.mount && you.mount.stats.fly)) top = Math.min(top, 3);   // wading
  return { top: top, push: push, friction: friction };
}


/* ===== Every frame ===== */
// Returns what you arrived at (if a click target was reached), else null.
export function updateYou(dt, time, camYaw) {
  let arrivedAt = null;
  // Chopping, mining and fishing have no "stop" button: pushing a movement key or the stick stops them.
  if (you.busy && wantsToMove()) you.busy = null;
  const dir = you.busy ? { x: 0, z: 0 } : wantedDirection(camYaw);
  if (dir.arrived && you.goingTo) { arrivedAt = you.goingTo; you.goingTo = null; }
  const pushing = dir.x !== 0 || dir.z !== 0;
  const flying = isFlying();

  // --- Water ---
  const onRoadHere = roadQuery(you.x, you.z).dist < ROAD_HALF_WIDTH || onRail(you.x, you.z);   // roads and railway tracks (and their bridges) are solid
  const depth = onRoadHere ? 0 : WATER_LEVEL - heightAt(you.x, you.z);
  you.swimming = depth > 0.9 && you.mode !== "ride";
  if (you.swimming && you.mode === "board") { setMode("walk"); ui.toast("Board in your backpack. Swimming!"); }

  // --- Running: Shift, while walking, as long as there's energy ---
  if ((held.has("shift") || stickPower() > 0.92) && you.mode === "walk" && !you.swimming && pushing && you.energy > 0) {
    you.running = true;
    you.energy = Math.max(0, you.energy - dt * 12 / (1 + level("running") * 0.1));
  } else {
    you.running = false;
    you.energy = Math.min(100, you.energy + dt * 6);
  }

  // --- Speed: push towards where you want to go, or roll on and slow down ---
  const h = handling(depth);
  if (you.grind) {
    const f = Math.max(0, 1 - (part("trucks") ? 0.1 : 0.3) * dt);   // iron trucks grind longer
    you.vx *= f;
    you.vz *= f;
  } else if (you.air === 0 || flying || you.chute) {   // a flyer (or a parachute) steers in the air too
    if (pushing) {
      const power = dir.power || 1;   // keys and clicks: always full; the stick: how hard it is pushed
      const tx = dir.x * h.top * power, tz = dir.z * h.top * power;
      const dx = tx - you.vx, dz = tz - you.vz;
      const gap = Math.hypot(dx, dz);
      const step = h.push * dt;
      if (gap <= step) { you.vx = tx; you.vz = tz; }
      else { you.vx += dx / gap * step; you.vz += dz / gap * step; }
    } else {
      const f = Math.max(0, 1 - h.friction * dt);
      you.vx *= f;
      you.vz *= f;
    }
  }

  // --- Move, but not through walls (or into deep water while riding) ---
  const speed = Math.hypot(you.vx, you.vz);
  const nx = you.x + you.vx * dt;
  const nz = you.z + you.vz * dt;
  const deep = you.mode === "ride" && !you.mount.stats.fly && WATER_LEVEL - heightAt(nx, nz) > 0.6 && roadQuery(nx, nz).dist >= ROAD_HALF_WIDTH && !onRail(nx, nz);
  if (deep) {
    you.vx = 0; you.vz = 0;
    ui.toast("Too deep to ride. F to get off and swim.");
  } else {
    // Houses and shops are flat boxes to blocked(), with no height. So anything flying (and a bit
    // above the ground) just passes over them, instead of hitting an invisible wall.
    const overRoofs = flying && you.air > 1.5;
    if (overRoofs || !blocked(nx, you.z, 0.35)) you.x = nx; else you.vx = 0;
    if (overRoofs || !blocked(you.x, nz, 0.35)) you.z = nz; else you.vz = 0;
  }
  if (speed > 0.3 && !you.qpReturn) you.heading = Math.atan2(you.vx, you.vz);

  // --- XP that trickles in from moving ---
  const dist = speed * dt;
  if (you.mode === "board" && you.air === 0) trickleXp("skating", dist * 0.3);
  if (you.mode === "ride" && you.mount.kind === "bike" && you.air === 0) trickleXp("biking", dist * 0.25);
  if (you.mode === "ride" && !you.mount.stats.fly && you.mount.kind !== "bike" && you.air === 0) trickleXp("animals", dist * 0.3);
  if (you.running) trickleXp("running", dist * 0.5);

  // --- The ground, and flying off it ---
  const ground = groundAt(you.x, you.z);
  if (!you.grind && you.air === 0 && you.mode !== "walk" && !flying) {
    const was = you.lastOn;
    // A quarter pipe's top: straight up, and you'll come back down going the other way.
    if (ground.on && atQuarterTop(ground.on, you.x, you.z)) {
      const o = ground.on;
      const into = you.vx * o.sin + you.vz * o.cos;   // speed towards the top
      if (into > 2) {
        you.air = 0.01;
        you.vy = into * o.lip;
        you.qpReturn = { vx: -you.vx * 0.85, vz: -you.vz * 0.85 };
        you.vx *= 0.04;
        you.vz *= 0.04;
        you.trick = you.mode === "board" ? "frontside air" : "wall ride";
        startAir();
      }
    } else if (was && ground.on !== was && ground.y < you.lastGround - 0.25) {
      // You left the obstacle and the ground dropped away: off the end of a kicker or a box.
      // (Rolling down a slope of the same obstacle doesn't count.)
      you.air = you.lastGround - ground.y;
      you.vy = was.lip * speed;
      if (was.lip > 0.3) {
        you.trick = you.mode === "board" ? (was.type === "kicker" ? "360 flip" : "kickflip") : (you.mount.kind === "bike" ? "tailwhip" : you.mount.stats.trick);
      }
      startAir();
    }
  }

  // --- Spinning: hold left or right (A / D, the arrow keys, or the stick) in the air, on a board, bike or animal ---
  // Nothing else steers you in the air, so left and right are free for this. On the ground the spin eases back to 0.
  const inTheAir = (you.air > 0 || you.vy > 0) && !you.grind && !flying && !you.chute && you.mode !== "walk";
  if (inTheAir) {
    const left = held.has("a") || held.has("arrowleft") || stick.x < -0.35;
    const right = held.has("d") || held.has("arrowright") || stick.x > 0.35;
    you.spin += ((left ? 1 : 0) - (right ? 1 : 0)) * SPIN_SPEED * dt;   // left = turn to your left
  } else {
    you.spin -= you.spin * Math.min(1, 14 * dt);
  }

  // --- In the air: gravity, landing, catching a rail; or locked onto a grind ---
  if (you.grind) {
    const g = you.grind.grind;
    const lx = g.bx - g.ax, lz = g.bz - g.az;
    const t = ((you.x - g.ax) * lx + (you.z - g.az) * lz) / (lx * lx + lz * lz);
    trickleXp("skating", 8 * dt);
    if (t < 0 || t > 1 || speed < 1) {
      you.grind = null;
      you.air = Math.max(0.01, g.top - ground.y);
      you.vy = 1.5;
      you.trick = null;
      startAir();
    } else {
      you.air = g.top - ground.y;
    }
  } else if (flying) {
    flyAircraft(dt, ground.y);
  } else if (you.chute) {
    // Under the parachute: sink slowly, and land when you reach the ground (or the water).
    you.air = Math.max(0, you.air - 2.5 * dt);
    if (you.air === 0) {
      you.chute = false;
      you.person.canopy.visible = false;
      ui.toast("Landed!");
    }
  } else if (you.air > 0 || you.vy > 0) {
    you.vy -= GRAVITY * dt;
    you.air += you.vy * dt;
    you.airTime += dt;
    if (you.mode !== "walk" && !flying && you.vy < 0) catchGrind(ground.y);   // boards, bikes and animals all grind
    if (!you.grind && you.air <= 0) land();
  }
  you.lastGround = ground.y;
  you.lastOn = you.air === 0 && !you.grind ? ground.on : null;

  // --- Put the body (and what you ride) where you are, and animate ---
  placeBody(ground.y, dt, time, speed);
  if (you.wagon) pullWagon();
  return arrivedAt;
}

/* ===== Flyers: hot air balloons and little planes =====
   Space climbs, Shift comes down, and with no key they drift down at their own `sink` speed
   (numbers in creatures.js). They can't sink below the ground or the water, so they always come
   down gently on land. F gets you off once you're on the ground. */
function isFlying() {
  return you.mode === "ride" && !!you.mount && !!you.mount.stats.fly;
}

function flyAircraft(dt, groundY) {
  const s = you.mount.stats;
  const floor = Math.max(0, 0.5 - groundY);   // never lower than just above the water or ground
  const fl = level("flying");
  const climb = s.climb * (1 + fl * 0.02);               // each level climbs a bit faster
  let rate = -s.sink * Math.max(0.4, 1 - fl * 0.02);     // and sinks a bit slower
  if (held.has(" ")) rate = climb;
  else if (held.has("shift")) rate = -climb;
  if (you.air > 0.6) trickleXp("flying", dt * 2.5);      // time in the air is what trains Flying
  you.air = Math.min(60, Math.max(floor, you.air + rate * dt));
  if (you.roll !== null) {
    you.roll += dt;   // a barrel roll takes one second
    if (you.roll >= 1) you.roll = null;
  }
  you.vy = 0;
  you.trick = null;
}

// Z in a little plane (in the air): one barrel roll. Balloons can't do it.
export function barrelRoll() {
  if (!you.mount || you.mount.kind !== "plane" || you.air < 0.6 || you.roll !== null) return;
  you.roll = 0;
  ui.toast("Barrel roll!");
}

function land() {
  you.air = 0;
  you.vy = 0;
  if (you.qpReturn) {
    you.vx = you.qpReturn.vx;
    you.vz = you.qpReturn.vz;
    you.heading = Math.atan2(you.vx, you.vz);
    you.qpReturn = null;
  }
  // Half turns: 1 = a 180, 2 = a 360. Land within about 50 degrees of a half turn and it counts.
  const half = Math.round(Math.abs(you.spin) / Math.PI);
  const clean = Math.abs(Math.abs(you.spin) - half * Math.PI) < SPIN_SLACK;
  const turned = half > 0 && clean;
  if (half > 0 && !clean) ui.toast("Sketchy landing!");
  // What's left over turns back by itself on the ground (see the spin part of updateYou).
  you.spin = Math.atan2(Math.sin(you.spin), Math.cos(you.spin));
  const name = turned ? (half * 180) + (you.trick ? " " + you.trick : "") : you.trick;
  if (name) {
    ui.toast(name.charAt(0).toUpperCase() + name.slice(1) + " landed!");
    const big = you.trick === "360 flip" || you.trick === "frontside air";
    const skill = you.mode === "board" ? "skating" : (you.mode === "ride" ? (you.mount.kind === "bike" ? "biking" : "animals") : null);
    if (skill) gainXp(skill, (you.trick === "bunny hop" ? 5 : big ? 30 : 15) + (turned ? half * 10 : 0));
  }
  you.trick = null;
}

// Falling onto a rail or ledge while rolling along it: lock on.
function catchGrind(groundY) {
  obstaclesNear(you.x, you.z).forEach(function (o) {
    if (you.grind || !o.grind) return;
    const g = o.grind;
    const lx = g.bx - g.ax, lz = g.bz - g.az;
    const len = Math.hypot(lx, lz);
    const t = ((you.x - g.ax) * lx + (you.z - g.az) * lz) / (len * len);
    if (t < 0 || t > 1) return;
    const side = Math.hypot(you.x - (g.ax + lx * t), you.z - (g.az + lz * t));
    const feet = groundY + you.air;
    const along = (you.vx * lx + you.vz * lz) / len;
    if (side < 0.7 && Math.abs(feet - g.top) < 0.45 && Math.abs(along) > 2) {
      you.grind = o;
      you.vx = lx / len * along;
      you.vz = lz / len * along;
      you.x = g.ax + lx * t;
      you.z = g.az + lz * t;
      you.vy = 0;
      you.trick = null;
      you.qpReturn = null;
      ui.toast(o.type === "ledge" ? "Ledge grind!" : "Grind!");
      gainXp("skating", 10);
    }
  });
}

function placeBody(groundY, dt, time, speed) {
  const g = you.person.group;
  const m = you.mount;
  let y = groundY + you.air;
  if (you.swimming) y = WATER_LEVEL - 1.35;
  if (you.mode === "board") y += 0.18;
  if (m) {
    // What you ride goes where you are; you sit on top of it.
    const thing = m.thing.group;
    thing.position.set(you.x, groundY + you.air, you.z);
    thing.rotation.set(0, you.heading + you.spin, 0);   // it spins with you
    y += m.stats.seat;
  }
  g.position.set(you.x, y, you.z);
  g.rotation.y -= you.spinShown;   // take last frame's spin off, so the smoothing below only sees the heading
  let turn = you.heading - g.rotation.y;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));   // the short way round
  g.rotation.y += turn * Math.min(1, dt * 10);
  if (m) g.rotation.y = you.heading;
  g.rotation.y += you.spin;
  you.spinShown = you.spin;
  animate(time, speed, turn);
}

function animate(time, speed, turn) {
  const p = you.person;
  const g = p.group;
  g.rotation.z = 0;
  you.board.rotation.set(0, 0, 0);
  p.armL.rotation.z = 0;
  p.armR.rotation.z = 0;
  const progress = Math.min(1, you.airTime / you.airDuration);
  const m = you.mount;

  if (you.swimming) {
    swing(p, time, 0.4);
    p.armL.rotation.x = time * 5;
    p.armR.rotation.x = time * 5 + Math.PI;
  } else if (you.mode === "board") {
    swing(p, time, 0);
    p.armL.rotation.z = 0.5;
    p.armR.rotation.z = -0.5;
    g.rotation.z = you.air === 0 ? -turn * 0.3 : 0;
    if (you.trick === "kickflip") you.board.rotation.z = progress * Math.PI * 2;
    if (you.trick === "360 flip") { you.board.rotation.z = progress * Math.PI * 2; you.board.rotation.y = progress * Math.PI * 2; }
    if (you.trick === "frontside air") g.rotation.y += progress * Math.PI;   // turn round in the air
    if (you.grind) p.legL.rotation.x = 0.3;
  } else if (m && m.stats.fly) {
    // Sitting in the basket or the cockpit. The flyer itself does the flying.
    swing(p, time, 0, 0);
    p.armL.rotation.x = -0.9;
    p.armR.rotation.x = -0.9;
    if (m.kind === "pigeon") { p.legL.rotation.x = -1.3; p.legR.rotation.x = -1.3; }   // sitting astride its back
    if (m.kind === "plane") m.thing.group.rotation.z = you.roll !== null ? you.roll * Math.PI * 2 : 0;   // the barrel roll
  } else if (m && m.kind === "bike") {
    swing(p, time, speed > 0.5 && you.air === 0 ? 0.7 : 0, speed * 1.5);
    p.armL.rotation.x = -1.1;
    p.armR.rotation.x = -1.1;
    const frame = m.thing.group.userData.frame;
    frame.rotation.set(0, you.trick === "tailwhip" ? progress * Math.PI * 2 : 0, 0);
    m.thing.group.rotation.x = you.trick === "bunny hop" ? -Math.sin(progress * Math.PI) * 0.4 : 0;
  } else if (m) {
    // Sitting on an animal or on someone's back: legs forward, hands down. They do the walking.
    p.legL.rotation.x = -1.3;
    p.legR.rotation.x = -1.3;
    p.armL.rotation.x = -0.6;
    p.armR.rotation.x = -0.6;
    animateCreature(m.thing, time, speed > 0.3 ? Math.min(1, speed / 3) : 0, 4 + speed * 1.2);
  } else if (!you.busy) {
    swing(p, time, speed > 0.3 ? Math.min(1, speed / 4.5) : 0, you.running ? 13 : 9);
  }
}

// The wagon hangs 2 units behind you on its handle, and is pulled along.
function pullWagon() {
  const w = you.wagon.group;
  const dx = w.position.x - you.x, dz = w.position.z - you.z;
  const d = Math.hypot(dx, dz) || 1;
  w.position.x = you.x + dx / d * 2;
  w.position.z = you.z + dz / d * 2;
  w.position.y = standHeight(w.position.x, w.position.z);
  w.rotation.y = Math.atan2(you.x - w.position.x, you.z - w.position.z);
}


/* ===== The camera: behind and above you, turned by dragging or Q/E, zoomed with the wheel ===== */
export const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
export const cam = { yaw: 3.7, pitch: 0.62, distance: 18, focus: new THREE.Vector3(you.x, 2, you.z) };

export function updateCamera(dt) {
  if (held.has("q")) cam.yaw += dt * 1.8;
  if (held.has("e")) cam.yaw -= dt * 1.8;
  const p = you.person.group.position;
  cam.focus.lerp(new THREE.Vector3(p.x, p.y + 1.4, p.z), Math.min(1, dt * 6));
  // If the camera would end up inside a building, move it closer to you until it's out.
  let d = cam.distance;
  for (; d > 3; d -= 0.5) {
    const x = cam.focus.x + Math.sin(cam.yaw) * Math.cos(cam.pitch) * d;
    const z = cam.focus.z + Math.cos(cam.yaw) * Math.cos(cam.pitch) * d;
    const y = cam.focus.y + Math.sin(cam.pitch) * d;
    if (y > TOWN.height + 16 || !blocked(x, z, 0.3)) break;
  }
  camera.position.set(
    cam.focus.x + Math.sin(cam.yaw) * Math.cos(cam.pitch) * d,
    cam.focus.y + Math.sin(cam.pitch) * d,
    cam.focus.z + Math.cos(cam.yaw) * Math.cos(cam.pitch) * d
  );
  const floor = heightAt(camera.position.x, camera.position.z) + 1;
  if (camera.position.y < floor) camera.position.y = floor;
  camera.lookAt(cam.focus);
}

