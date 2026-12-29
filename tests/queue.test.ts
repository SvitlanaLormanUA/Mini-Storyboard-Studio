import { expect, it } from "vitest";
import { Queue } from "../server/queue.ts";

it("gives users turns, so a big scene of one doesn't block another", async () => {
  const queue = new Queue(3);
  const started: string[] = [];
  const finish: (() => void)[] = [];
  const add = (owner: string, name: string) =>
    queue.add(owner, () => {
      started.push(name);
      return new Promise((resolve) => finish.push(resolve));
    });

  for (let i = 1; i <= 6; i++) add("anya", `a${i}`);
  add("oleh", "o1");
  add("oleh", "o2");
  expect(started).toEqual(["a1", "a2", "a3"]);

  for (let i = 0; i < 5; i++) {
    finish[i]?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The limit is common to everyone.
    expect(started.length - (i + 1)).toBe(3);
  }
  expect(started.slice(3)).toEqual(["a4", "o1", "a5", "o2", "a6"]);
});
