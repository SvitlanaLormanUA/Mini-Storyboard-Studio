import { Fragment, type ReactNode } from "react";
import { NothingFound } from "./TopBar.tsx";
import type { DataView } from "./useDataView.ts";

interface Props<T> {
  view: Pick<DataView<T>, "data">;
  itemKey: (item: T) => string;
  /** Renders the whole card as a `<li>`. */
  children: (item: T) => ReactNode;
  topBar?: ReactNode;
  /** Cards get as many columns as fit at this width. */
  minCardWidth?: string;
}

/** A grid of cards; the card itself is up to the caller. */
export function DataCards<T>({
  view,
  itemKey,
  children,
  topBar,
  minCardWidth = "25rem",
}: Props<T>) {
  return (
    <div className="rounded-md border bg-background p-2 pt-0 shadow-sm">
      {topBar}
      {view.data.length === 0 ? (
        <NothingFound />
      ) : (
        <ol
          className="grid gap-2"
          style={{
            gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${minCardWidth}), 1fr))`,
          }}
        >
          {view.data.map((item) => (
            <Fragment key={itemKey(item)}>{children(item)}</Fragment>
          ))}
        </ol>
      )}
    </div>
  );
}
