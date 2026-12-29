import type { ShotDraft } from "../../shared/types.ts";
import { SAMPLE_SCENE } from "../../shared/sample-scene.ts";
import { UserError } from "../errors.ts";
import type { Llm } from "./client.ts";

/**
 * Canned answers for LLM_PROVIDER=demo: lets a reviewer open the board without a key.
 * The first answer is wrong on purpose, so the real validation and repair loop runs.
 */
export function createDemoLlm(delayMs = 2500): Llm {
  return {
    async complete(messages) {
      // The prompt marks parts of the scene as [1], [2]: ignore the marks.
      const squash = (text: string) =>
        text
          .replace(/\[\d+\]/g, "")
          .replace(/\s+/g, " ")
          .trim();
      if (!messages.some((m) => squash(m.content).includes(squash(SAMPLE_SCENE)))) {
        throw new UserError(
          503,
          "Демо-режим знає лише приклад сцени. Щоб розбити свою, додайте ключ LLM у файл .env.",
        );
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      const isRepair = messages.some((m) => m.role === "assistant");
      return JSON.stringify({ shots: isRepair ? DEMO_SHOTS : brokenShots() });
    },
  };
}

const EVENING = "Rooftop restaurant, evening, city lights";
const NIGHT = "Empty rooftop restaurant, night";
const JACKET = "red silk slip dress, wrapped in Claire's grey suit jacket";
const NO_JACKET = "grey suit trousers, white shirt, no jacket";

type Row = Omit<ShotDraft, "n" | "outfits" | "line"> & Partial<Pick<ShotDraft, "outfits" | "line">>;

const rows: Row[] = [
  {
    duration: 4,
    setting: EVENING,
    framing: "wide",
    characters: ["maya"],
    action: "Maya waits alone at a corner table, city lights behind her",
  },
  {
    duration: 2,
    setting: EVENING,
    framing: "insert",
    characters: ["maya"],
    action: "Maya checks her phone, the screen shows no messages",
  },
  {
    duration: 3,
    setting: EVENING,
    framing: "medium",
    characters: ["maya", "claire"],
    action: "Claire arrives out of breath and sits down without asking",
  },
  {
    duration: 4,
    setting: EVENING,
    framing: "close-up",
    characters: ["claire"],
    action: "Claire leans in, still catching her breath",
    line: { speaker: "claire", text: "You weren't supposed to find out like this." },
  },
  {
    duration: 4,
    setting: EVENING,
    framing: "close-up",
    characters: ["maya"],
    action: "Maya listens without moving, eyes fixed on Claire",
    line: { speaker: "claire", text: "I wanted to tell you myself, before the board meeting," },
  },
  {
    duration: 5,
    setting: EVENING,
    framing: "over-shoulder",
    characters: ["maya", "claire"],
    action: "Claire speaks faster, her hands pressed to the table",
    line: {
      speaker: "claire",
      text: "before anyone from the family could twist it into something it isn't,",
    },
  },
  {
    duration: 3,
    setting: EVENING,
    framing: "close-up",
    characters: ["maya"],
    action: "Maya looks away toward the city",
    line: { speaker: "claire", text: "because I know how it looks" },
  },
  {
    duration: 4,
    setting: EVENING,
    framing: "close-up",
    characters: ["claire"],
    action: "Claire holds Maya's gaze, her voice drops",
    line: { speaker: "claire", text: "and I know what you think of me right now." },
  },
  {
    duration: 2,
    setting: EVENING,
    framing: "close-up",
    characters: ["maya"],
    action: "Maya turns back, cold and direct",
    line: { speaker: "maya", text: "Then tell me. Now." },
  },
  {
    duration: 4,
    setting: EVENING,
    framing: "medium",
    characters: ["maya", "claire"],
    action: "A waiter sets down two glasses of wine, neither woman touches them",
  },
  {
    duration: 5,
    setting: EVENING,
    framing: "insert",
    characters: ["maya", "claire"],
    action: "Claire slides a folded document across the table, Maya reads it and her hand shakes",
  },
  {
    duration: 4,
    setting: NIGHT,
    framing: "wide",
    characters: ["maya"],
    outfits: { maya: JACKET },
    action: "Maya stands alone at the railing, looking out at the dark city",
  },
  {
    duration: 4,
    setting: NIGHT,
    framing: "medium",
    characters: ["maya", "claire"],
    outfits: { maya: JACKET, claire: NO_JACKET },
    action: "Claire joins Maya at the railing",
    line: { speaker: "claire", text: "I'm not leaving you alone with this." },
  },
  {
    duration: 3,
    setting: NIGHT,
    framing: "close-up",
    characters: ["maya", "claire"],
    outfits: { maya: JACKET, claire: NO_JACKET },
    action: "Maya says nothing and takes Claire's hand",
  },
];

/** Which parts of the sample scene each shot shows. */
const PARTS = [[1], [1], [2], [3], [3], [3], [3], [3], [4], [5], [6], [7], [7, 8], [9]];

export const DEMO_SHOTS = rows.map((row, i): ShotDraft & { parts: number[] } => ({
  outfits: {},
  line: null,
  ...row,
  n: i + 1,
  parts: PARTS[i] ?? [],
}));

/** Two typical mistakes: a line that is too long and an extra listed as a character. */
function brokenShots(): ShotDraft[] {
  return DEMO_SHOTS.map((shot) => {
    if (shot.n === 6) return { ...shot, duration: 3 };
    if (shot.n === 10) return { ...shot, characters: [...shot.characters, "waiter"] };
    return shot;
  });
}
