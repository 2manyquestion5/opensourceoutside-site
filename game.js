/*
  game.js: the starting point. It loads the other files, sets up the screen, the input and
  the light, and runs the game loop.

  The code, from the ground up (all in js/):
    land.js      the shape of the world: hills, water, mountains, roads. Only numbers.
    shapes.js    every 3D thing, built from boxes and cones. Doesn't know where things go.
    state.js     what the game remembers about you: the save, backpack, skills.
    world.js     the world around you in chunks: ground, roads, trees, worn things, walls.
    obstacles.js everything you can skate: kickers, quarter pipes, fun boxes, ledges, rails.
    creatures.js people and animals walking about (and how each one rides).
    city.js      the old city: square, shops, row houses, park, skate spots, street life, crew.
    towns.js     villages scattered over the world, the railways, and the trains on them.
    you.js       you and how you move (momentum, board, riding, tricks), and the camera.
    actions.js   what happens when you use things: F, riding, fixing, chopping, planting, shops.
    build.js     building with logs: the build menu (C) and placing things.
    quests.js    the baker's quest.
    ui.js        everything on top: quest box, backpack, dialogs, skills, map.
    update.js    the "Update available" button. Loaded by index.html, not from here.

  THREE.something is the three.js library. Built into the browser: document, window,
  localStorage, requestAnimationFrame, Math. Everything else is ours.
*/

import * as THREE from "./vendor/three.module.js";
import { WATER_LEVEL, TOWN, skatePark } from "./js/land.js";
import { windowGlass } from "./js/shapes.js";
import { save, store } from "./js/state.js";
import { setViewRadius } from "./js/world.js";
import { setupTouch } from "./js/touch.js";
import { scene, clickables, groundMeshes, updateChunks, loadPlantedTrees, updatePlantedTrees, loadYourThings, CHUNK, trees, bikes, wagons, rocks, fires, updateFires, refillRocks } from "./js/world.js";
import { buildCity, updateCity, crew, park, shops } from "./js/city.js";
import { creatures, updateCreatures } from "./js/creatures.js";
import { you, held, buildYou, setMode, jump, updateYou, camera, cam, updateCamera, barrelRoll } from "./js/you.js";
import { interact, updateActions, plant, pressF, fPrompt } from "./js/actions.js";
import { placing, place, cancelPlacing, turnPlacing, updatePlacing } from "./js/build.js";
import { ui } from "./js/ui.js";
import { trainsGroup, updateTrains } from "./js/towns.js";
import { buildSky, updateSky, growSky } from "./js/sky.js";
import { buildYard, updateOsos, updateTractor, applyShirt } from "./js/osos.js";


/* ===== Screen ===== */
const canvas = document.getElementById("world");
// A touch screen with a finger as the main pointer = a phone or tablet. Only these get the lighter
// settings below; computers draw exactly as before.
const isTouch = window.matchMedia("(pointer: coarse)").matches;

const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: !isTouch });   // smoothing edges is costly on a phone
renderer.setPixelRatio(isTouch ? Math.min(window.devicePixelRatio, 1.5) : Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  // A phone held upright is much narrower than tall, so the same view angle shows a thin slice of
  // the world. Widen the angle (up to 70 degrees) so you still see to the sides.
  if (isTouch) {
    const halfTan = Math.min(Math.tan(35 * Math.PI / 180), Math.max(Math.tan(25 * Math.PI / 180), 0.34 / camera.aspect));
    camera.fov = 2 * Math.atan(halfTan) * 180 / Math.PI;
  }
  camera.updateProjectionMatrix();
}


/* ===== Input: clicking, dragging, keys ===== */
const raycaster = new THREE.Raycaster();
let press = null;
let started = false;

canvas.addEventListener("pointerdown", function (event) {
  if (event.pointerType === "touch") return;   // fingers are handled in js/touch.js
  press = { x: event.clientX, y: event.clientY, moved: 0 };
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", function (event) {
  if (event.pointerType === "touch") return;   // fingers are handled in js/touch.js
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
  if (event.pointerType === "touch") return;   // fingers are handled in js/touch.js
  if (press && press.moved <= 6 && started) clickAt(event.clientX, event.clientY);
  press = null;
});

// How close you walk to each kind of thing before using it.
const STOP_AT = { npc: 3.2, tree: 1.6, item: 2, crew: 2, creature: 2, bike: 1.8, board: 1.2, wagon: 2.2, built: 2.5, rock: 1.8, fire: 2 };

// A click: something you can use? Walk there and use it. The ground? Walk there.
function clickAt(sx, sy) {
  const pointer = new THREE.Vector2(sx / window.innerWidth * 2 - 1, -(sy / window.innerHeight) * 2 + 1);
  if (place()) return;   // building: a click places it
  raycaster.setFromCamera(pointer, camera);
  ui.hideDialog();
  you.busy = null;
  const hit = raycaster.intersectObjects(Array.from(clickables), true)[0];
  if (hit && hit.object.userData.thing) {
    const thing = Object.assign({}, hit.object.userData.thing, { creature: hit.object.userData.creature });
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
  if (["w", "a", "s", "d", "q", "e", "shift", " ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key)) {
    held.add(key);
    if (key.startsWith("arrow")) event.preventDefault();
  }
  if (!started) return;
  if (key === " ") { event.preventDefault(); jump(); }
  if (key === "b") toggleBoard();
  if (key === "f") pressF();
  if (key === "z") barrelRoll();
  if (key === "c") ui.showTab("craft");
  if (key === "i") ui.showTab("inventory");
  if (key === "k") ui.showTab("skills");
  if (key === "j") ui.showTab("quest");
  if (key === "r") turnPlacing();
  if (key === "enter") place();
  if (key === "m") ui.toggleMap();
  if (key === "escape") { ui.closeAll(); cancelPlacing(); }
});
document.addEventListener("keyup", function (event) { held.delete(event.key.toLowerCase()); });
window.addEventListener("blur", function () { held.clear(); });

function toggleBoard() {
  if (you.mount) { ui.toast("Get off first (F)."); return; }
  if (you.swimming) return;
  setMode(you.mode === "board" ? "walk" : "board");
}


document.getElementById("start-button").addEventListener("click", function () {
  started = true;
  document.getElementById("start").hidden = true;
  document.querySelector(".hud-top").hidden = false;
  document.getElementById("side-panel").hidden = false;
  ui.showTab("inventory");
  ui.showDialog("Crew", "Morning! Welcome to the old town. There's a board by your feet and bikes by the bike shop: walk up and press F. Open Source Outside, on the north side of the square, has a map for you.", [
    { label: "Let's go", main: true, run: ui.hideDialog },
  ]);
});


/* ===== Day and night =====
   A "hemisphere" light (soft light from sky and ground) and a "directional" light (sun or moon,
   which casts shadows). Fog in the sky's colour hides the edge of the land. */
const skyLight = new THREE.HemisphereLight("#ffffff", "#444444", 1);
const sun = new THREE.DirectionalLight("#ffffff", 1);
sun.castShadow = true;
sun.shadow.mapSize.set(isTouch ? 1024 : 2048, isTouch ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -35, right: 35, top: 35, bottom: -35, near: 1, far: 140 });
scene.add(skyLight, sun, sun.target, trainsGroup);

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

// 1 = normal. The quality steps below make it smaller on a slow phone, so the world fades out sooner.
let fogScale = 1;

function applyTime() {
  const t = currentTheme() === "light" ? TIMES.day : TIMES.night;
  scene.background = new THREE.Color(t.sky);
  scene.fog = new THREE.Fog(t.sky, 50 * fogScale, 120 * fogScale);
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
let promptTimer = 0;
let last = performance.now();

/* ===== Keeping it smooth on a phone =====
   Every 2 seconds: was the average frame slower than 25 ms (under 40 frames a second)? Then take one
   step down. Steps only go down, never back up, so the picture doesn't flicker between settings.
     1  draw at pixel ratio 1 (fewer pixels)
     2  the sun's shadow map gets 4 times smaller, and fog hides the land sooner
     3  fewer chunks around you
     4  no shadows */
let slowStep = 0;
let frameTotal = 0, frameCount = 0;

function slowerSettings() {
  slowStep++;
  if (slowStep === 1) { renderer.setPixelRatio(1); resize(); }
  if (slowStep === 2) {
    sun.shadow.mapSize.set(512, 512);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    fogScale = 0.7; applyTime();
  }
  if (slowStep === 3) { setViewRadius(2); updateChunks(you.x, you.z); }
  if (slowStep === 4) sun.castShadow = false;
}

function checkSpeed(rawDt) {
  if (!isTouch || !started || slowStep >= 4) return;
  frameTotal += rawDt;
  frameCount++;
  if (frameTotal < 2) return;
  if (frameTotal / frameCount > 0.025) slowerSettings();
  frameTotal = 0; frameCount = 0;
}

function tick(now) {
  if (!document.hidden) checkSpeed(Math.min((now - last) / 1000, 0.25));
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  const time = now / 1000;

  const arrived = updateYou(dt, time, cam.yaw);
  if (arrived) interact(arrived);
  updateActions(dt, time);
  updateCreatures(dt, time);
  updatePlacing();
  updateFires(time);
  // What F would do: worked out 5 times a second (it checks everything nearby, so not every frame).
  promptTimer -= dt;
  if (promptTimer <= 0) { promptTimer = 0.25; ui.prompt(started ? fPrompt() : null); if (started) ui.drawMinimap(); refillRocks(); }
  updateCity(dt, time, you.x, you.z);
  updateTrains(time, you.x, you.z);
  updateTractor(dt);
  const yardNews = updateOsos(dt, time);
  if (yardNews) ui.toast(yardNews);
  const skyNews = updateSky(time, dt, you);
  if (skyNews) ui.toast(skyNews);
  updatePlantedTrees(Date.now());
  updateCamera(dt);
  ui.updateEnergy();

  const here = Math.floor(you.x / CHUNK) + "," + Math.floor(you.z / CHUNK);
  if (here !== lastChunk) {
    lastChunk = here;
    updateChunks(you.x, you.z);
    growSky(you.x, you.z);
  }

  sun.position.set(you.x + 30, 60, you.z + 20);
  sun.target.position.set(you.x, 0, you.z);
  water.position.set(Math.round(you.x / 10) * 10, WATER_LEVEL, Math.round(you.z / 10) * 10);

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

window.addEventListener("resize", resize);
resize();
setupTouch({ tap: clickAt, isStarted: function () { return started; }, toggleBoard: toggleBoard });
buildCity();
buildYard();
applyShirt();
buildYou();
loadYourThings();
loadPlantedTrees();
buildSky();
growSky(you.x, you.z);
applyTime();
store();
updateChunks(you.x, you.z);
requestAnimationFrame(tick);

// For testing in the browser console: window.oso.you, window.oso.save. update.js uses window.oso.store.
window.oso = { store: store, scene: scene, you: you, save: save, TOWN: TOWN, interact: interact, setMode: setMode, jump: jump, trees: trees,
  park: park, plant: plant, skatePark: skatePark, held: held, bikes: bikes, wagons: wagons, rocks: rocks, fires: fires, creatures: creatures, pressF: pressF, place: place };
