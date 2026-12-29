import type { ReactNode } from "react";
import { NothingFound } from "./TopBar.tsx";
import type { DataView } from "./useDataView.ts";

interface Props<T> {
  view: Pick<DataView<T>, "data">;
  itemKey: (item: T) => string;
  children: (item: T) => ReactNode;
  /** Usually a TopBar; a short list does without it. */
  topBar?: ReactNode;
}

/** Compact rows one under another, divided by lines. */
export function DataList<T>({ view, itemKey, children, topBar }: Props<T>) {
  return (
    <div className="overflow-hidden rounded-md border bg-card shadow-xs">
      {topBar && <div className="border-b px-2">{topBar}</div>}
      {view.data.length === 0 ? (
        <NothingFound />
      ) : (
        <ul className="divide-y">
          {view.data.map((item) => (
            <li key={itemKey(item)}>{children(item)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
