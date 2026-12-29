export interface GeneratedImage {
  imageUrl: string;
}

export type Generator = (prompt: string) => Promise<GeneratedImage>;

/** A failure the provider reports; the message is shown on the card. */
export class GenerationError extends Error {}

const FAILURES = [
  "Сервіс генерації перевантажений.",
  "Генерація тривала надто довго і перервалась.",
  "Сервіс повернув пошкоджену картинку.",
];

export const FAILURE_RATE = 0.2;
const MIN_MS = 5_000;
const MAX_MS = 20_000;

/**
 * Behaves like a real image API: slow, unreliable, returns a URL.
 * To plug in a real one, write another function of type Generator.
 */
export function createFakeGenerator(random: () => number = Math.random): Generator {
  return async (_prompt) => {
    await new Promise((resolve) => setTimeout(resolve, MIN_MS + random() * (MAX_MS - MIN_MS)));
    if (random() < FAILURE_RATE) {
      throw new GenerationError(FAILURES[Math.floor(random() * FAILURES.length)]);
    }
    const seed = Math.floor(random() * 36 ** 8).toString(36);
    return { imageUrl: `https://picsum.photos/seed/shot-${seed}/360/640` };
  };
}
