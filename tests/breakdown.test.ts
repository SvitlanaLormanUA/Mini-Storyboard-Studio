import { describe, expect, it, vi } from "vitest";
import { breakDownScene, MAX_REPAIRS } from "../server/breakdown/run.ts";
import { characters } from "../server/characters.ts";
import type { Llm, Message } from "../server/llm/client.ts";
import { createDemoLlm, DEMO_SHOTS } from "../server/llm/demo.ts";
import { SAMPLE_SCENE } from "../shared/sample-scene.ts";

const good = JSON.stringify({ shots: DEMO_SHOTS });
const bad = JSON.stringify({ shots: DEMO_SHOTS.map((s) => ({ ...s, duration: 9 })) });
const invented = JSON.stringify({
  shots: DEMO_SHOTS.map((s) =>
    s.n === 1 ? { ...s, line: { speaker: "maya", text: "I hate you." } } : s,
  ),
});
const cutOff = JSON.stringify({ shots: DEMO_SHOTS.slice(0, 2) });

function scripted(...answers: (string | Error)[]) {
  const calls: Message[][] = [];
  const llm: Llm = {
    async complete(messages) {
      calls.push([...messages]);
      const answer = answers[calls.length - 1] ?? answers.at(-1);
      if (answer instanceof Error) throw answer;
      return answer as string;
    },
  };
  return { llm, calls };
}
const run = (llm: Llm, onRepair = vi.fn()) =>
  breakDownScene({ sceneText: SAMPLE_SCENE, characters, llm, onRepair });

describe("breakDownScene", () => {
  it("asks once when the answer is valid", async () => {
    const { llm, calls } = scripted(good);
    expect(await run(llm)).toMatchObject({ ok: true, repairs: 0, warnings: [] });
    expect(calls).toHaveLength(1);
  });

  it("sends the exact errors back with the previous answer", async () => {
    const { llm, calls } = scripted(bad, good);
    expect(await run(llm)).toMatchObject({ ok: true, repairs: 1 });
    const [assistant, repair] = calls[1]?.slice(-2) ?? [];
    expect(assistant).toEqual({ role: "assistant", content: bad });
    expect(repair?.content).toContain("Shot 1: duration is 9");
  });

  it("stops after the allowed repairs and returns the issues", async () => {
    const { llm, calls } = scripted(bad);
    const onRepair = vi.fn();
    const result = await run(llm, onRepair);
    expect(calls).toHaveLength(1 + MAX_REPAIRS);
    expect(onRepair).toHaveBeenCalledTimes(MAX_REPAIRS);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues).toHaveLength(DEMO_SHOTS.length);
  });

  it("asks for a dropped event and takes the repaired answer", async () => {
    const { llm, calls } = scripted(JSON.stringify({ shots: DEMO_SHOTS.slice(0, -1) }), good);
    expect(await run(llm)).toMatchObject({ ok: true, repairs: 1, warnings: [] });
    expect(calls[1]?.at(-1)?.content).toContain("She takes Claire's hand");
  });

  it("never shows a scene with lost lines, even after all repairs", async () => {
    expect(await run(scripted(cutOff).llm)).toMatchObject({ ok: false });
  });

  it("keeps a valid answer with warnings if repairs make it worse", async () => {
    const { llm } = scripted(invented, bad);
    const result = await run(llm);
    expect(result).toMatchObject({ ok: true, repairs: 0 });
    if (result.ok) expect(result.warnings).toHaveLength(1);
  });

  it("keeps a valid answer with warnings if the LLM then goes down", async () => {
    expect(await run(scripted(invented, new Error("429")).llm)).toMatchObject({ ok: true });
  });

  it("passes an LLM outage on instead of repeating it", async () => {
    const { llm, calls } = scripted(new Error("down"));
    await expect(run(llm)).rejects.toThrow("down");
    expect(calls).toHaveLength(1);
  });

  it("demo mode goes through one real repair", async () => {
    expect(await run(createDemoLlm(0))).toMatchObject({ ok: true, repairs: 1, warnings: [] });
  });
});
