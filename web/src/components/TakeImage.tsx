import { useState } from "react";
import type { Take } from "../../../shared/types.ts";

interface Props {
  take: Take;
  alt: string;
  /** Thumbnail: only an icon fits when the image is missing. */
  compact?: boolean;
}

/** An image that says so when it can't load, instead of a broken icon. */
export function TakeImage({ take, alt, compact }: Props) {
  const [attempt, setAttempt] = useState(0);
  const [broken, setBroken] = useState(false);

  if (broken) {
    const message = "Картинка не завантажилась. Натисніть, щоб повторити";
    return (
      <span
        data-broken
        className="grid size-full place-items-center p-2 text-center text-xs text-white"
        title={message}
        onClick={(event) => {
          // The frame around it opens the takes; this click only reloads.
          event.stopPropagation();
          setAttempt(attempt + 1);
          setBroken(false);
        }}
      >
        {compact ? "↻" : message}
      </span>
    );
  }
  return (
    <img
      key={attempt}
      className="size-full object-cover"
      src={take.imageUrl ?? ""}
      alt={alt}
      width={360}
      height={640}
      onError={() => setBroken(true)}
    />
  );
}
