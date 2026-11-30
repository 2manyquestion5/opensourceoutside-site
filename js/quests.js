/*
  quests.js: the baker's quest, step by step.

  save.quest holds the step you're on. Each step has a title and a line of text for the quest
  box at the top left. Some steps finish by themselves when something is true (you have an
  axe, you have 10 logs); others finish when you talk to someone or do something (actions.js
  moves those on with setStep).

  To add a quest later: the same idea, with its own steps and its own number in the save.
*/

import { save, store, has, count, gainXp } from "./state.js";
import { ui } from "./ui.js";

export const LOGS_WANTED = 10;

export function logsTotal() { return count("log") + save.wagon; }

const STEPS = [
  { title: "The baker needs help", text: "The bakery is on the square, south-west of the crossing. Click the baker to talk." },
  { title: "Get an axe", text: "The tool shop is on the north-east corner of the square." },
  { title: "Cut 10 logs", text: function () {
      return "Logs: " + logsTotal() + " / " + LOGS_WANTED + ". The woods are outside the city. " +
        "You can carry 4 logs: borrow a bike at the bike rack and hook on a wagon for 20 more.";
    } },
  { title: "Bring the logs", text: "Take the 10 logs to the baker." },
  { title: "Plant it back", text: "Plant the sapling in the park, west of the square. Click it in your backpack." },
  { title: "Quest done", text: "The oven's warm and the park has a new tree. Keep exploring: fix things, skate, level up." },
];

export function questBox() {
  const s = STEPS[Math.min(save.quest, STEPS.length - 1)];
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
  if (save.quest === 1 && has("axe")) setStep(2);
  if (save.quest === 2 && logsTotal() >= LOGS_WANTED) setStep(3);
}
