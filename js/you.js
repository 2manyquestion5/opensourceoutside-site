/*
  you.js: you, and how you move. Also the camera that follows you.

  MOMENTUM. You have a speed (vx, vz) that stays between frames. Keys or a click give you a
  direction; each mode then has three numbers:
    top speed   how fast you can go
    push        how quickly you reach that speed (and how quickly you can turn)
    friction    how quickly you slow down when you stop pushing
  Walking: quick push, strong friction, so it feels direct. Board and bike: slow push, little
  friction, so you roll on. In the air nothing pushes or brakes: you keep the speed you took
  off with. That's why a kickflip no longer stops you.

  Modes: "walk" (Shift to run), "board", "bike". Swimming happens by itself in deep water.

  Jumps: "air" = how high you are above the ground, "vy" = how fast you're going up. Gravity
  takes vy down every frame. Tricks are just the board or bike spinning while you're in the air.
  Grinding: falling onto a rail on the board, moving along it, locks you onto the rail.
*/

import * as THREE from "../vendor/three.module.js";
import { WATER_LEVEL, ROAD_HALF_WIDTH, TOWN, SQUARE_HALF, roadQuery, heightAt, standHeight } from "./land.js";
import { buildPerson, buildBoard, buildBike, buildWagon, swing } from "./shapes.js";
import { scene, blocked } from "./world.js";
import { rails, rampHeight } from "./city.js";
import { save, level, gainXp, trickleXp } from "./state.js";
import { ui } from "./ui.js";

const GRAVITY = 18;

export const you = {
  person: null, board: null, bike: null, wagonMesh: null,
  x: TOWN.x + 2, z: TOWN.z + 9,   // start on the square, south of the crossing
  vx: 0, vz: 0,
  heading: Math.PI,
  mode: "walk",
  running: false,
  energy: 100,          // run energy, 0–100
  swimming: false,
  air: 0, vy: 0, airTime: 0, airDuration: 1,
  trick: null,          // name of the trick in this jump, or null
  grind: null,          // the rail you're on, or null
  lastRamp: 0,
  wagon: false,         // is the wagon hooked onto your bike?
  target: null,         // where a click sent you: { x, z }
  goingTo: null,        // what you clicked, to use when you arrive
  stopAt: 0.2,
  busy: null,           // something you're doing in place (chopping); actions.js runs it
  warnedGrass: false,
};

export const held = new Set();   // keys held down right now

export function buildYou() {
  you.person = buildPerson({ body: "#2f8a9a", legs: "#2b2440", cap: "#3f3560" });
  you.board = buildBoard();
  you.board.position.y = -0.18;
  you.bike = buildBike("#c8503a");
  you.bike.position.y = -0.38;
  you.board.visible = false;
  you.bike.visible = false;
  you.person.group.add(you.board, you.bike);
  scene.add(you.person.group);
  you.wagonMesh = buildWagon();
  you.wagonMesh.visible = false;
  scene.add(you.wagonMesh);
}

export function setMode(mode) {
  you.mode = mode;
  you.board.visible = mode === "board";
  you.bike.visible = mode === "bike";
  if (mode !== "bike") setWagon(false);
  ui.refresh();
}

export function setWagon(on) {
  you.wagon = on;
  you.wagonMesh.visible = on;
  if (on) you.wagonMesh.position.set(you.x - Math.sin(you.heading) * 2, 0, you.z - Math.cos(you.heading) * 2);
  ui.refresh();
}

// Space: jump. On a grind, it jumps you off the rail.
export function jump() {
  if (you.swimming || you.busy) return;
  if (you.grind) {
    you.grind = null;
    you.vy = 5;
    you.trick = "kickflip";
    startAir();
    return;
  }
  if (you.air > 0) return;
  const speed = Math.hypot(you.vx, you.vz);
  if (you.mode === "board") { you.vy = 6.5 + level("skating") * 0.05; you.trick = "kickflip"; }
  else if (you.mode === "bike") { you.vy = 6 + level("biking") * 0.05; you.trick = speed > 4 && !you.wagon ? "tailwhip" : "bunny hop"; }
  else { you.vy = 5.5; you.trick = null; }
  you.air = 0.001;
  startAir();
}

function startAir() {
  you.airTime = 0;
  you.airDuration = 2 * you.vy / GRAVITY;   // how long until you come down on flat ground
}

// The ground under (x, z), including the square's paving and the ramp.
function groundAt(x, z) {
  let g = standHeight(x, z);
  if (Math.abs(x - TOWN.x) < SQUARE_HALF && Math.abs(z - TOWN.z) < SQUARE_HALF) g = Math.max(g, TOWN.height + 0.05);
  return g + rampHeight(x, z);
}

// Which way the keys (or a click target) want you to go, as a direction of length 0 or 1.
function wantedDirection(camYaw) {
  const forward = (held.has("w") || held.has("arrowup") ? 1 : 0) - (held.has("s") || held.has("arrowdown") ? 1 : 0);
  const right = (held.has("d") || held.has("arrowright") ? 1 : 0) - (held.has("a") || held.has("arrowleft") ? 1 : 0);
  if (forward || right) {
    you.target = null;
    you.goingTo = null;
    // The camera looks along (−sin yaw, −cos yaw); "right" is 90° from that.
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

// The three numbers for the mode you're in (see the top of this file).
function handling(smooth, depth) {
  let top, push, friction;
  if (you.mode === "board") {
    top = smooth ? 9 + level("skating") * 0.25 : 3.5;
    push = 7;
    friction = smooth ? 0.7 : 3;
  } else if (you.mode === "bike") {
    top = (smooth ? 11 + level("biking") * 0.3 : 6.5) * (you.wagon ? 0.8 : 1);
    push = 9;
    friction = smooth ? 1.1 : 2.5;
  } else {
    top = you.running ? 8 : 4.5;
    push = 30;
    friction = 18;
  }
  if (you.swimming) { top = 2.2; push = 6; friction = 4; }
  else if (depth > 0.2) top = Math.min(top, 3);   // wading
  return { top: top, push: push, friction: friction };
}

// Runs every frame. Returns what you arrived at (if a click target was reached), else null.
export function updateYou(dt, time, camYaw) {
  let arrivedAt = null;
  const dir = you.busy ? { x: 0, z: 0 } : wantedDirection(camYaw);
  if (dir.arrived && you.goingTo) { arrivedAt = you.goingTo; you.goingTo = null; }
  const pushing = dir.x !== 0 || dir.z !== 0;
  if (pushing && you.busy) you.busy = null;

  // --- Water ---
  const onRoadHere = roadQuery(you.x, you.z).dist < ROAD_HALF_WIDTH;
  const depth = onRoadHere ? 0 : WATER_LEVEL - heightAt(you.x, you.z);
  you.swimming = depth > 0.9;
  if (you.swimming && you.mode === "board") { setMode("walk"); ui.toast("Board under your arm. Swimming!"); }

  // --- Running: Shift, while walking, as long as there's energy ---
  const wantsRun = held.has("shift") && you.mode === "walk" && !you.swimming && pushing;
  if (wantsRun && you.energy > 0) {
    you.running = true;
    you.energy = Math.max(0, you.energy - dt * 12 / (1 + level("running") * 0.1));
  } else {
    you.running = false;
    you.energy = Math.min(100, you.energy + dt * 6);
  }

  // --- Speed: push towards where you want to go, or roll on and slow down ---
  const smooth = onRoadHere || (Math.abs(you.x - TOWN.x) < SQUARE_HALF && Math.abs(you.z - TOWN.z) < SQUARE_HALF);
  const h = handling(smooth, depth);
  if (you.grind) {
    // Locked to the rail: no pushing; only a little friction.
    const f = Math.max(0, 1 - 0.3 * dt);
    you.vx *= f;
    you.vz *= f;
  } else if (you.air === 0) {
    if (pushing) {
      const tx = dir.x * h.top, tz = dir.z * h.top;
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
  if (you.mode !== "walk" && !smooth && pushing && !you.warnedGrass && you.air === 0) {
    ui.toast("Grass is slow going. Roads and the square are smooth.");
    you.warnedGrass = true;
  }

  // --- Move, but not through walls. Try x and z separately, so you slide along walls. ---
  const speed = Math.hypot(you.vx, you.vz);
  const nx = you.x + you.vx * dt;
  const nz = you.z + you.vz * dt;
  const bikeInWater = you.mode === "bike" && WATER_LEVEL - heightAt(nx, nz) > 0.5 && roadQuery(nx, nz).dist >= ROAD_HALF_WIDTH;
  if (bikeInWater) {
    you.vx = 0; you.vz = 0;
    ui.toast("Bikes don't swim. Get off first.");
  } else {
    if (!blocked(nx, you.z, 0.35)) you.x = nx; else you.vx = 0;
    if (!blocked(you.x, nz, 0.35)) you.z = nz; else you.vz = 0;
  }
  if (speed > 0.3) you.heading = Math.atan2(you.vx, you.vz);

  // --- XP that trickles in from moving ---
  const dist = speed * dt;
  if (you.mode === "board" && smooth && you.air === 0) trickleXp("skating", dist * 0.3);
  if (you.mode === "bike" && you.air === 0) trickleXp("biking", dist * 0.25);
  if (you.running) trickleXp("running", dist * 0.5);

  // --- The ramp: leaving its high end fast launches you ---
  const ramp = rampHeight(you.x, you.z);
  if (you.mode !== "walk" && you.air === 0 && you.lastRamp > 0.7 && ramp === 0 && speed > 3) {
    you.air = you.lastRamp;
    you.vy = 2.5 + speed * 0.35;
    you.trick = you.mode === "board" ? "360 flip" : "tailwhip";
    startAir();
  }
  you.lastRamp = ramp;

  // --- In the air: gravity, landing, and catching a rail ---
  const ground = groundAt(you.x, you.z);
  if (you.grind) {
    const r = you.grind;
    const len = Math.hypot(r.bx - r.ax, r.bz - r.az);
    const t = ((you.x - r.ax) * (r.bx - r.ax) + (you.z - r.az) * (r.bz - r.az)) / (len * len);
    trickleXp("skating", 8 * dt);
    if (t < 0 || t > 1 || speed < 1) {
      // Off the end of the rail: drop down.
      you.grind = null;
      you.air = Math.max(0.01, r.top - ground);
      you.vy = 1.5;
      you.trick = null;
      startAir();
    } else {
      you.air = r.top - ground;
    }
  } else if (you.air > 0 || you.vy > 0) {
    you.vy -= GRAVITY * dt;
    you.air += you.vy * dt;
    you.airTime += dt;
    if (you.mode === "board" && you.vy < 0) catchRail(ground, speed);
    if (!you.grind && you.air <= 0) {
      you.air = 0;
      you.vy = 0;
      if (you.trick) {
        ui.toast(trickName(you.trick) + " landed!");
        gainXp(you.mode === "bike" ? "biking" : "skating", you.trick === "bunny hop" ? 5 : you.trick === "360 flip" ? 30 : 15);
      }
      you.trick = null;
    }
  }

  // --- Put the body where you are, and animate it ---
  const g = you.person.group;
  let y = ground + you.air;
  if (you.swimming) y = WATER_LEVEL - 1.35;        // shoulders under, head above
  if (you.mode === "board") y += 0.18;
  if (you.mode === "bike") y += 0.38;
  g.position.set(you.x, y, you.z);
  let turn = you.heading - g.rotation.y;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));   // the short way round
  g.rotation.y += turn * Math.min(1, dt * 10);
  animate(time, speed, turn);

  if (you.wagon) updateWagon();
  return arrivedAt;
}

function trickName(t) { return t.charAt(0).toUpperCase() + t.slice(1); }

// Falling onto a rail while rolling along it: lock on.
function catchRail(ground, speed) {
  rails.forEach(function (r) {
    if (you.grind) return;
    const lx = r.bx - r.ax, lz = r.bz - r.az;
    const len = Math.hypot(lx, lz);
    const t = ((you.x - r.ax) * lx + (you.z - r.az) * lz) / (len * len);
    if (t < 0 || t > 1) return;
    const side = Math.hypot(you.x - (r.ax + lx * t), you.z - (r.az + lz * t));
    const feet = ground + you.air;
    const along = (you.vx * lx + you.vz * lz) / len;   // speed along the rail
    if (side < 0.6 && Math.abs(feet - r.top) < 0.45 && Math.abs(along) > 2) {
      you.grind = r;
      you.vx = lx / len * along;   // keep only the speed along the rail
      you.vz = lz / len * along;
      you.x = r.ax + lx * t;
      you.z = r.az + lz * t;
      you.vy = 0;
      you.trick = null;
      ui.toast("Grind!");
      gainXp("skating", 10);
    }
  });
}

function animate(time, speed, turn) {
  const p = you.person;
  const g = p.group;
  g.rotation.z = 0;
  you.board.rotation.set(0, 0, 0);
  you.bike.userData.frame.rotation.set(0, 0, 0);
  you.bike.rotation.x = 0;
  // How far through the jump you are, 0 to 1, for spinning tricks once.
  const progress = Math.min(1, you.airTime / Math.max(0.3, you.airDuration));

  if (you.swimming) {
    swing(p, time, 0.4);
    p.armL.rotation.x = time * 5;
    p.armR.rotation.x = time * 5 + Math.PI;
  } else if (you.mode === "board") {
    swing(p, time, 0);
    p.armL.rotation.z = 0.5;    // arms out for balance
    p.armR.rotation.z = -0.5;
    g.rotation.z = you.air === 0 ? -turn * 0.3 : 0;
    if (you.trick === "kickflip") you.board.rotation.z = progress * Math.PI * 2;
    if (you.trick === "360 flip") { you.board.rotation.z = progress * Math.PI * 2; you.board.rotation.y = progress * Math.PI * 2; }
    if (you.grind) p.legL.rotation.x = 0.3;
  } else if (you.mode === "bike") {
    // Pedalling: legs go round with speed; hands on the bars.
    swing(p, time, speed > 0.5 && you.air === 0 ? 0.7 : 0, speed * 1.5);
    p.armL.rotation.x = -1.1;
    p.armR.rotation.x = -1.1;
    p.armL.rotation.z = 0;
    p.armR.rotation.z = 0;
    if (you.trick === "tailwhip") you.bike.userData.frame.rotation.y = progress * Math.PI * 2;
    if (you.trick === "bunny hop") you.bike.rotation.x = -Math.sin(progress * Math.PI) * 0.4;
  } else {
    p.armL.rotation.z = 0;
    p.armR.rotation.z = 0;
    if (!you.busy) swing(p, time, speed > 0.3 ? Math.min(1, speed / 4.5) : 0, you.running ? 13 : 9);
  }
}

// The wagon hangs 2 units behind the bike on its handle, and is pulled along.
function updateWagon() {
  const w = you.wagonMesh;
  const dx = w.position.x - you.x, dz = w.position.z - you.z;
  const d = Math.hypot(dx, dz) || 1;
  w.position.x = you.x + dx / d * 2;
  w.position.z = you.z + dz / d * 2;
  w.position.y = groundAt(w.position.x, w.position.z);
  w.rotation.y = Math.atan2(you.x - w.position.x, you.z - w.position.z);
  const shown = save.wagon > 0 ? Math.ceil(save.wagon * 6 / 20) : 0;
  w.userData.logs.children.forEach(function (log, i) { log.visible = i < shown; });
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
  // (blocked() only knows footprints, so above the rooftops (y > 16) anything goes.)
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
  const floor = heightAt(camera.position.x, camera.position.z) + 1;   // never under a hill
  if (camera.position.y < floor) camera.position.y = floor;
  camera.lookAt(cam.focus);
}
