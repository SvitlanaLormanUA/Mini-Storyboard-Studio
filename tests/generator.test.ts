import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeGenerator, GenerationError } from "../server/generator.ts";

afterEach(() => vi.useRealTimers());

describe("fake generator", () => {
  it("takes 5–20 s and fails about every fifth time", async () => {
    vi.useFakeTimers();
    const generate = createFakeGenerator();
    const start = Date.now();
    const times: number[] = [];
    let failed = 0;
    const all = Array.from({ length: 5000 }, () =>
      generate("prompt")
        .then(({ imageUrl }) => {
          expect(imageUrl).toMatch(/^https:\/\/picsum\.photos\/seed\/[\w-]+\/360\/640$/);
        })
        .catch((error) => {
          expect(error).toBeInstanceOf(GenerationError);
          failed++;
        })
        .finally(() => times.push(Date.now() - start)),
    );
    await vi.advanceTimersByTimeAsync(20_001);
    await Promise.all(all);
    expect(Math.min(...times)).toBeGreaterThanOrEqual(5_000);
    expect(Math.max(...times)).toBeLessThanOrEqual(20_000);
    expect(failed / 5000).toBeGreaterThan(0.17);
    expect(failed / 5000).toBeLessThan(0.23);
  });
});
