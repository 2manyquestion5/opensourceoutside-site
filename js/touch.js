/*
  touch.js: playing with fingers, on phones and tablets.

  The idea: the game is played with a few "keys held down" (you.js: `held`) and a few actions
  (jump, F, board, barrel roll). Fingers don't press keys, so this file stands in for them: it
  presses the same keys and calls the same actions. The rest of the game doesn't know the
  difference, and on a computer this file does nothing at all (see the first line of setupTouch).

  What a finger does, on the 3D world:
    starts in the lower left part of the screen and drags   the walk stick (appears under your thumb)
    starts anywhere else and drags                           turns the camera
    two fingers (outside the walk zone) moving apart/together  zoom
    a quick touch without dragging                           a tap: walk there, or use the thing (clickAt)

  Buttons, bottom right, shown only when they mean something:
    Jump (the trick on a board or bike, and the jump on foot), the F action ("Ride the bike",
    "Get off"...: the same text the F hint shows on a computer), Board, and in the air: Climb,
    Dive, Roll. While building: Place, Turn, Cancel.

  Built into the browser: document, window, Map, performance.now, PointerEvent.
  Our own names: fingers, stick (you.js), cam (you.js), setupTouch, tap (from game.js).
*/

import { you, held, stick, cam, jump, barrelRoll } from "./you.js";
import { pressF } from "./actions.js";
import { placing, place, turnPlacing, cancelPlacing } from "./build.js";
import { has } from "./state.js";

const STICK_RADIUS = 56;     // how far (in pixels) you drag the stick for full speed
const DRAG_START = 8;        // pixels a finger must move before it counts as a drag and not a tap
const TAP_MAX_TIME = 600;    // a touch longer than this (in milliseconds) is not a tap

export function setupTouch(opts) {
  // Only on touch screens. On a computer the whole game stays as it was.
  if (!window.matchMedia("(pointer: coarse)").matches) return;
  document.documentElement.classList.add("touch");

  const canvas = document.getElementById("world");
  const fingers = new Map();   // every finger on the world right now: id -> where it started and is
  let stickId = null;          // which finger is the walk stick, or null
  let pinchLast = null;        // distance between two look fingers at the last move, or null

  /* ----- No accidental browser behaviour ----- */
  canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });   // long press menu
  document.addEventListener("contextmenu", function (e) { e.preventDefault(); });
  document.addEventListener("gesturestart", function (e) { e.preventDefault(); });   // iPhone pinch zoom
  document.addEventListener("touchmove", function (e) { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

  /* ----- The stick, drawn only while a thumb is on it ----- */
  const ring = document.createElement("div");
  ring.className = "stick-ring";
  ring.hidden = true;
  const knob = document.createElement("div");
  knob.className = "stick-knob";
  ring.appendChild(knob);
  document.body.appendChild(ring);

  function inWalkZone(x, y) {
    return x < window.innerWidth * 0.5 && y > window.innerHeight * 0.4;
  }

  /* ----- Fingers on the world ----- */
  canvas.addEventListener("pointerdown", function (e) {
    if (e.pointerType !== "touch") return;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, moved: 0, role: null, t: performance.now() });
    pinchLast = null;
  });

  canvas.addEventListener("pointermove", function (e) {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    f.x = e.clientX;
    f.y = e.clientY;
    f.moved += Math.abs(dx) + Math.abs(dy);

    // A touch becomes a drag once it has moved a bit. Where it started decides what kind.
    if (!f.role && f.moved > DRAG_START) {
      if (stickId === null && inWalkZone(f.sx, f.sy) && opts.isStarted()) {
        f.role = "stick";
        stickId = e.pointerId;
        ring.style.left = f.sx + "px";
        ring.style.top = f.sy + "px";
        ring.hidden = false;
      } else {
        f.role = "look";
      }
    }

    if (f.role === "stick") {
      let sx = (f.x - f.sx) / STICK_RADIUS, sy = (f.y - f.sy) / STICK_RADIUS;
      const len = Math.hypot(sx, sy);
      if (len > 1) { sx /= len; sy /= len; }   // the stick can't go past its edge
      stick.x = sx;
      stick.y = sy;
      knob.style.transform = "translate(" + sx * STICK_RADIUS + "px," + sy * STICK_RADIUS + "px)";
    } else if (f.role === "look") {
      const looking = Array.from(fingers.values()).filter(function (o) { return o.role === "look"; });
      if (looking.length >= 2) {
        // Pinch: fingers apart = closer to you, together = further away.
        const d = Math.hypot(looking[0].x - looking[1].x, looking[0].y - looking[1].y);
        if (pinchLast) cam.distance = Math.min(34, Math.max(7, cam.distance * pinchLast / d));
        pinchLast = d;
      } else {
        cam.yaw -= dx * 0.008;
        cam.pitch = Math.min(1.25, Math.max(0.25, cam.pitch + dy * 0.005));
      }
    }
  });

  function lift(e) {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    fingers.delete(e.pointerId);
    pinchLast = null;
    if (f.role === "stick") {
      stickId = null;
      stick.x = 0;
      stick.y = 0;
      ring.hidden = true;
      knob.style.transform = "";
    } else if (!f.role && e.type === "pointerup" && performance.now() - f.t < TAP_MAX_TIME && opts.isStarted()) {
      opts.tap(e.clientX, e.clientY);
    }
  }
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);

  /* ----- Buttons ----- */
  const root = document.createElement("div");
  root.id = "touch-controls";
  root.hidden = true;
  document.body.appendChild(root);

  // A button that does something once, the moment it is touched (not after you lift: feels faster).
  function button(name, label, run) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "button touch-button t-" + name;
    b.textContent = label;
    b.hidden = true;
    b.addEventListener("pointerdown", function (e) { e.preventDefault(); run(); });
    root.appendChild(b);
    return b;
  }

  // A button that holds a key down for as long as it is touched (Climb = Space, Dive = Shift).
  function holdButton(name, label, key) {
    const b = button(name, label, function () { held.add(key); });
    const release = function () { held.delete(key); };
    b.addEventListener("pointerup", release);
    b.addEventListener("pointercancel", release);
    b.addEventListener("pointerleave", release);
    return b;
  }

  const buttons = {
    act: button("act", "", pressF),
    jump: button("jump", "Jump", jump),
    board: button("board", "Board", opts.toggleBoard),
    climb: holdButton("climb", "Climb", " "),
    dive: holdButton("dive", "Dive", "shift"),
    roll: button("roll", "Roll", barrelRoll),
    place: button("place", "Place", place),
    turn: button("turn", "Turn", turnPlacing),
    cancel: button("cancel", "Cancel", cancelPlacing),
  };

  // Which buttons make sense right now. A few times a second is plenty.
  const promptLine = document.getElementById("prompt");
  setInterval(function () {
    const started = opts.isStarted();
    root.hidden = !started;
    if (!started) return;
    const flyer = !!(you.mount && you.mount.stats.fly);
    const building = !!placing.recipe;
    function show(b, yes) { if (b.hidden === yes) b.hidden = !yes; }

    show(buttons.jump, !flyer && !building);
    show(buttons.board, !flyer && !you.mount && !building && has("board"));
    show(buttons.climb, flyer && !building);
    show(buttons.dive, flyer && !building);
    show(buttons.roll, flyer && you.mount.kind === "plane" && you.air > 0.6 && !building);
    show(buttons.place, building);
    show(buttons.turn, building);
    show(buttons.cancel, building);

    // The F button says what F would do ("Ride the bike"). The game already works that out for the
    // hint line, so read it from there. In the air the hint lists keys; there F means bailing out.
    const hint = promptLine.hidden ? "" : promptLine.textContent;
    const label = hint.startsWith("F: ") ? hint.slice(3) : hint ? "Bail out" : "";
    if (buttons.act.textContent !== label) buttons.act.textContent = label;
    show(buttons.act, !!label && !building);
  }, 150);

  // The start screen's help text is about keys; here it should describe fingers.
  const help = document.querySelector("#start .start-box .hint");
  if (help) help.textContent = "Left thumb: walk (push to the edge to run). Drag anywhere else to turn the camera, pinch to zoom. Tap people and things to talk to them or use them, and tap a tree or rock to start chopping or mining. Buttons at the bottom right: jump (tricks), get on and off, your board, and climb or dive in the air. In the air on a board or bike, hold the stick left or right to spin.";
}
