/*
  quests.js: the baker's quest, step by step.

  save.quest holds the step you're on. Each step has a title and a line of text for the quest
  box at the top left. Some steps finish by themselves when something is true (you have an
  axe, you have 10 logs); others finish when you talk to someone or do something (actions.js
  moves those on with setStep).

  To add a quest later: the same idea, with its own steps and its own number in the save.
*/

import { save, store, has, gainXp, count } from "./state.js";
import { logsAvailable } from "./build.js";
import { ui } from "./ui.js";

export const LOGS_WANTED = 10;
export const LITTER_WANTED = 8;
export const STONES_WANTED = 5;

// The Open Source Outside crew's quests (save.q2 is the step). They start once you have the map:
// litter, then the work belt, then stones, then the shirt, then two fixes, then the tractor key.
const STEPS2 = [
  { title: "Pick up litter", text: function () { return "Litter on the market square: " + save.litter.length + " / " + LITTER_WANTED + ". Click each piece to pick it up."; } },
  { title: "Tell Open Source Outside", text: "Go to the counter at Open Source Outside. They have a reward for you." },
  { title: "Bring 5 stones", text: function () { return "Stones: " + count("stone") + " / " + STONES_WANTED + ". Borrow a pickaxe at the tool shop and mine rocks outside town."; } },
  { title: "Hand over the stones", text: "Take the 5 stones to the counter at Open Source Outside." },
  { title: "Fix 2 worn things", text: function () { return "Fixed: " + save.fixed.length + " / 2. Fix benches, potholes or trail posts, or send the crew from your map (M)."; } },
  { title: "See the foreman", text: "The foreman in the Open Source Outside work yard has a key for you." },
];

const STEPS = [
  { title: "The baker needs help", text: "The bakery is on the square, south-west of the crossing. Click the baker to talk." },
  { title: "Get an axe", text: "The tool shop is on the north-east corner of the square." },
  { title: "Cut 10 logs", text: function () {
      return "Logs: " + logsAvailable() + " / " + LOGS_WANTED + ". The woods are outside the city: " +
        "grab a bike (F) to get there faster. Tip: 6 logs build a wagon (C) that carries 20.";
    } },
  { title: "Bring the logs", text: "Take the 10 logs to the baker." },
  { title: "Plant it back", text: "Plant the sapling in the park, west of the square. Click it in your backpack." },
  { title: "Quest done", text: "The oven's warm and the park has a new tree. Keep exploring: fix things, skate, level up." },
];

export function questBox() {
  // First: the map. Until Open Source Outside has given it to you, that is the quest.
  if (!save.hasMap) {
    return { title: "Get your map", text: "Open Source Outside is the big purple building on the north side of the square. Go in and talk to the person at the counter." };
  }
  const s = STEPS[Math.min(save.quest, STEPS.length - 1)];
  if (save.q2 < STEPS2.length) {   // the OSOS crew's quest comes first, and the baker's is mentioned after it
    const q = STEPS2[save.q2];
    return { title: q.title, text: (typeof q.text === "function" ? q.text() : q.text) + "   Also: " + s.title + "." };
  }
  return { title: s.title, text: typeof s.text === "function" ? s.text() : s.text };
}

export function setStep(step) {
  save.quest = step;
  store();
  if (step === STEPS.length - 1) {
    ui.toast("Quest done!");
    gainXp("planting", 50);
    gainXp("woodcutting", 50);
  }
}

// Steps that finish by themselves. Called whenever the save changes.
export function checkQuest() {
  if (save.q2 === 0 && save.litter.length >= LITTER_WANTED) { save.q2 = 1; store(); ui.toast("All the litter is gone! Tell Open Source Outside."); }
  if (save.q2 === 2 && count("stone") >= STONES_WANTED) { save.q2 = 3; store(); }
  if (save.q2 === 4 && save.fixed.length >= 2) { save.q2 = 5; store(); ui.toast("Two things fixed! See the foreman in the work yard."); }
  if (save.quest === 1 && has("axe")) setStep(2);
  if (save.quest === 2 && logsAvailable() >= LOGS_WANTED) setStep(3);
}
