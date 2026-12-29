import { describe, expect, it } from "vitest";
import { validateAnswer } from "../server/breakdown/validate.ts";
import { characters } from "../server/characters.ts";
import { DEMO_SHOTS } from "../server/llm/demo.ts";
import { countWords, maxWords } from "../shared/rules.ts";
import { SAMPLE_SCENE } from "../shared/sample-scene.ts";
import type { ShotDraft } from "../shared/types.ts";

const check = (shots: unknown) =>
  validateAnswer(JSON.stringify({ shots }), SAMPLE_SCENE, characters);
const withShot = (n: number, patch: Partial<Record<keyof ShotDraft, unknown>>) =>
  DEMO_SHOTS.map((shot) => (shot.n === n ? { ...shot, ...patch } : shot));

describe("words", () => {
  it("counts spoken words, not punctuation", () => {
    expect(countWords("You weren't — supposed to … go.")).toBe(5);
  });
  it("rounds the limit down", () => {
    expect([2, 3, 4, 5, 6].map(maxWords)).toEqual([5, 7, 10, 12, 15]);
  });
});

describe("validateAnswer", () => {
  it("accepts a correct breakdown of the sample scene", () => {
    const result = check(DEMO_SHOTS);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.shots).toHaveLength(DEMO_SHOTS.length);
  });

  it("reads JSON inside a code fence", () => {
    const raw = `Here you go:\n\`\`\`json\n${JSON.stringify({ shots: DEMO_SHOTS })}\n\`\`\``;
    expect(validateAnswer(raw, SAMPLE_SCENE, characters).errors).toEqual([]);
  });

  it.each([
    ["not JSON", "sorry, I can't"],
    ["cut-off JSON", '{"shots":[{"n":1'],
    ["no shots", "{}"],
    ["empty list", '{"shots":[]}'],
  ])("rejects %s", (_name, raw) => {
    expect(validateAnswer(raw, SAMPLE_SCENE, characters).errors).toHaveLength(1);
  });

  it.each([
    ["a missing field", 2, { action: undefined }, "action"],
    ["a duration under 2s", 2, { duration: 1 }, "duration is 1"],
    ["a duration over 6s", 2, { duration: 7 }, "duration is 7"],
    [
      "an unknown speaker",
      1,
      { line: { speaker: "nurse", text: "Hi." } },
      'line.speaker "nurse" does not exist',
    ],
    ["an unknown character", 10, { characters: ["maya", "waiter"] }, '"waiter" does not exist'],
    ["a line that doesn't fit", 6, { duration: 3 }, "12 words but 3s fits at most 7"],
    ["broken numbering", 3, { n: 9 }, "expected 3"],
  ])("rejects %s and names the shot", (_name, n, patch, hint) => {
    const { errors } = check(withShot(n, patch));
    expect(errors).toHaveLength(1);
    expect(errors[0]?.shot).toBe(n);
    expect(errors[0]?.hint).toContain(hint);
  });

  it("rejects Claire's whole monologue in one shot", () => {
    const text = SAMPLE_SCENE.match(/CLAIRE: (You[\s\S]+?)\n\n/)?.[1];
    const { errors } = check(withShot(4, { duration: 6, line: { speaker: "claire", text } }));
    expect(errors[0]?.hint).toContain("46 words but 6s fits at most 15");
  });

  it("rejects an answer that lost a line", () => {
    const { errors } = check(withShot(7, { line: null }));
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain("Claire");
  });

  it("rejects a scene cut off in the middle", () => {
    const { errors } = check(DEMO_SHOTS.slice(0, 2));
    expect(errors).toHaveLength(3);
  });

  it("warns about invented dialogue", () => {
    const line = { speaker: "maya", text: "I hate you." };
    const { errors, warnings } = check(withShot(1, { line }));
    expect(errors).toEqual([]);
    expect(warnings.some((w) => w.shot === 1)).toBe(true);
  });
});
