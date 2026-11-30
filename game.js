/*
  game.js: the starting point. It loads the other files, sets up the screen, the input and
  the light, and runs the game loop.

  The code, from the ground up (all in js/):
    land.js      the shape of the world: hills, water, mountains, roads. Only numbers.
    shapes.js    every 3D thing, built from boxes and cones. Doesn't know where things go.
    state.js     what the game remembers about you: the save, backpack, skills.
    world.js     the world around you in chunks: ground, roads, trees, worn things, walls.
    city.js      the old city: square, shops, row houses, park, ramp, rail, bike rack, crew.
    you.js       you and how you move (momentum, board, bike, tricks), and the camera.
    actions.js   what happens when you use things: fixing, chopping, planting, shops.
    quests.js    the baker's quest.
    ui.js        everything on top: quest box, backpack, dialogs, skills, map.

  THREE.something is the three.js library. Built into the browser: document, window,
  localStorage, requestAnimationFrame, Math. Everything else is ours.
*/

import * as THREE from "./vendor/three.module.js";
import { WATER_LEVEL, TOWN } from "./js/land.js";
import { windowGlass } from "./js/shapes.js";
import { save, store } from "./js/state.js";
import { scene, clickables, groundMeshes, updateChunks, loadPlantedTrees, updatePlantedTrees, CHUNK } from "./js/world.js";
import { buildCity, updateCity, setRackBikes, crew } from "./js/city.js";
import { you, held, buildYou, setMode, jump, updateYou, camera, cam, updateCamera } from "./js/you.js";
import { interact, updateActions, plant } from "./js/actions.js";
import { trees } from "./js/world.js";
import { park, shops, rack } from "./js/city.js";
import { ui } from "./js/ui.js";


/* ===== Screen ===== */
const canvas = document.getElementById("world");
const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}


/* ===== Input: clicking, dragging, keys ===== */
const raycaster = new THREE.Raycaster();
let press = null;
let started = false;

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
    cam.yaw -= dx * 0.006;
    cam.pitch = Math.min(1.25, Math.max(0.25, cam.pitch + dy * 0.004));
  }
});

canvas.addEventListener("pointerup", function (event) {
  if (press && press.moved <= 6 && started) clickAt(event.clientX, event.clientY);
  press = null;
});

// How close you walk to each kind of thing before using it.
const STOP_AT = { npc: 3.2, tree: 1.6, rack: 2, item: 2, crew: 2 };

// A click: something you can use? Walk there and use it. The ground? Walk there.
function clickAt(sx, sy) {
  const pointer = new THREE.Vector2(sx / window.innerWidth * 2 - 1, -(sy / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  ui.hideDialog();
  you.busy = null;
  const hit = raycaster.intersectObjects(Array.from(clickables), true)[0];
  if (hit && hit.object.userData.thing) {
    const thing = hit.object.userData.thing;
    const p = new THREE.Vector3();
    hit.object.getWorldPosition(p);
    you.target = { x: p.x, z: p.z };
    you.goingTo = thing;
    you.stopAt = STOP_AT[thing.kind] || 2;
    // Already close enough? Use it straight away.
    if (Math.hypot(p.x - you.x, p.z - you.z) < you.stopAt) { you.target = null; you.goingTo = null; interact(thing); }
    return;
  }
  const ground = raycaster.intersectObjects(groundMeshes, false)[0];
  if (ground) {
    you.target = { x: ground.point.x, z: ground.point.z };
    you.goingTo = null;
    you.stopAt = 0.3;
  }
}

canvas.addEventListener("wheel", function (event) {
  event.preventDefault();
  cam.distance = Math.min(34, Math.max(7, cam.distance + event.deltaY * 0.02));
}, { passive: false });

document.addEventListener("keydown", function (event) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const key = event.key.toLowerCase();
  if (["w", "a", "s", "d", "q", "e", "shift", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
    held.add(key);
    if (key.startsWith("arrow")) event.preventDefault();
  }
  if (!started) return;
  if (key === " ") { event.preventDefault(); jump(); }
  if (key === "b") toggleBoard();
  if (key === "m") ui.toggleMap();
  if (key === "k") ui.toggleSkills();
  if (key === "escape") ui.closeAll();
});
document.addEventListener("keyup", function (event) { held.delete(event.key.toLowerCase()); });
window.addEventListener("blur", function () { held.clear(); });

function toggleBoard() {
  if (you.mode === "bike") { ui.toast("Return the bike at the rack first."); return; }
  if (you.swimming) return;
  setMode(you.mode === "board" ? "walk" : "board");
}
document.getElementById("board-button").addEventListener("click", toggleBoard);

document.getElementById("start-button").addEventListener("click", function () {
  started = true;
  document.getElementById("start").hidden = true;
  document.querySelector(".hud-top").hidden = false;
  document.getElementById("backpack").hidden = false;
  if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
  ui.showDialog("Crew", "Morning! Welcome to the old town. The baker on the square is looking for help. Grab your board (B) or have a look around.", [
    { label: "Grab my board", main: true, run: function () { setMode("board"); ui.hideDialog(); } },
    { label: "I'll walk", run: ui.hideDialog },
  ]);
});


/* ===== Day and night =====
   A "hemisphere" light (soft light from sky and ground) and a "directional" light (sun or moon,
   which casts shadows). Fog in the sky's colour hides the edge of the land. */
const skyLight = new THREE.HemisphereLight("#ffffff", "#444444", 1);
const sun = new THREE.DirectionalLight("#ffffff", 1);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, near: 1, far: 140 });
scene.add(skyLight, sun, sun.target);

const water = new THREE.Mesh(
  new THREE.PlaneGeometry(500, 500).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({ color: "#4a86b8", transparent: true, opacity: 0.85, flatShading: true })
);
scene.add(water);

const TIMES = {
  day:   { sky: "#c9d8ec", ground: "#7a6a5a", hemi: 1.2, light: "#fff4e0", sun: 2.2, windows: 0 },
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
  scene.fog = new THREE.Fog(t.sky, 50, 120);
  skyLight.color.set(t.sky);
  skyLight.groundColor.set(t.ground);
  skyLight.intensity = t.hemi;
  sun.color.set(t.light);
  sun.intensity = t.sun;
  windowGlass.emissiveIntensity = t.windows;
  document.getElementById("theme-button").setAttribute("aria-label", currentTheme() === "dark" ? "Switch to day" : "Switch to night");
}

document.getElementById("theme-button").addEventListener("click", function () {
  const next = currentTheme() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("theme", next); } catch (e) {}
  applyTime();
});


/* ===== The game loop ===== */
let lastChunk = "";
let last = performance.now();

function tick(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const time = now / 1000;

  const arrived = updateYou(dt, time, cam.yaw);
  if (arrived) interact(arrived);
  updateActions(dt, time);
  updateCity(dt, time, you.x, you.z);
  updatePlantedTrees(Date.now());
  updateCamera(dt);
  ui.updateEnergy();

  const here = Math.floor(you.x / CHUNK) + "," + Math.floor(you.z / CHUNK);
  if (here !== lastChunk) {
    lastChunk = here;
    updateChunks(you.x, you.z);
  }

  sun.position.set(you.x + 30, 60, you.z + 20);
  sun.target.position.set(you.x, 0, you.z);
  water.position.set(Math.round(you.x / 10) * 10, WATER_LEVEL, Math.round(you.z / 10) * 10);

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

window.addEventListener("resize", resize);
resize();
buildCity();
buildYou();
setRackBikes(3);
loadPlantedTrees();
applyTime();
store();
updateChunks(you.x, you.z);
requestAnimationFrame(tick);

// For testing in the browser console: window.oso.you, window.oso.save
window.oso = { scene: scene, camera: camera, you: you, save: save, crew: crew, TOWN: TOWN, interact: interact, setMode: setMode, jump: jump, trees: trees, park: park, shops: shops, rack: rack, plant: plant, held: held };
