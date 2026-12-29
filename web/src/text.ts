import type { LetterResult } from "../../shared/api.ts";
import type { ShotStatus } from "../../shared/status.ts";
import type { Framing } from "../../shared/types.ts";

const rules = new Intl.PluralRules("uk");

/** plural(5, "шот", "шоти", "шотів") -> "5 шотів" */
export function plural(count: number, one: string, few: string, many: string): string {
  const form = rules.select(count);
  return `${count} ${form === "one" ? one : form === "few" ? few : many}`;
}

export const FRAMING_LABEL: Record<Framing, string> = {
  wide: "загальний план",
  medium: "середній план",
  "close-up": "крупний план",
  "over-shoulder": "через плече",
  insert: "деталь",
};

export type Counts = Record<ShotStatus, number>;

/** One sentence under the progress: what is going on and what to do next. */
export function nextStep(counts: Counts): string {
  const { idle, queued, generating, ready, failed, approved } = counts;
  const total = idle + queued + generating + ready + failed + approved;
  const running = generating + queued;

  if (approved === total) return "Усі шоти апрувнуто. Сцену можна монтувати.";
  if (idle === total) {
    return "Перегляньте шоти, за потреби виправте дію чи репліку і запустіть генерацію.";
  }

  const todo: string[] = [];
  if (failed) {
    todo.push(`перезапустіть ${plural(failed, "шот", "шоти", "шотів")} з помилкою`);
  }
  if (ready) {
    todo.push(`оберіть дубль і натисніть «Апрув» у ${plural(ready, "шоті", "шотах", "шотах")}`);
  }
  if (!running && idle) {
    todo.push(`запустіть ще ${plural(idle, "шот", "шоти", "шотів")}`);
  }

  if (running) {
    const status = queued
      ? `Генерується ${generating}, у черзі ${queued}.`
      : `Генерується ${plural(generating, "шот", "шоти", "шотів")}.`;
    return todo.length
      ? `${status} Тим часом ${todo.join(" та ")}.`
      : `${status} Один кадр займає 5–20 с. Тим часом можна редагувати інші шоти.`;
  }
  const text = todo.join(" та ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/** Doesn't say whether there is such an account. */
export const resetSent = ({ sends }: LetterResult) =>
  sends
    ? "Якщо акаунт із цією поштою є, лист уже в дорозі. Перевірте й спам."
    : "Якщо акаунт із цією поштою є, посилання надруковано в терміналі сервера: пошту не налаштовано.";

export const letterSent = ({ sends }: LetterResult) =>
  sends
    ? "Лист надіслано. Якщо його немає, перевірте спам."
    : "Пошту на сервері не налаштовано, тому посилання надруковано в його терміналі.";
