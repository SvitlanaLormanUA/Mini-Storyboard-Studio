import { useState } from "react";
import { select, type Selection, type SelectOpts } from "./select.ts";

export interface DataView<T> extends Selection<T> {
  search: string;
  setSearch: (value: string) => void;
  setPageIndex: (value: number) => void;
}

type Options<T> = Pick<SelectOpts<T>, "text" | "filter" | "pageSize">;

/**
 * What a DataList or DataCards shows now. The items come from the live state, so there is
 * nothing to load and results never flash a spinner over the page.
 */
export function useDataView<T>(items: T[], options: Options<T>): DataView<T> {
  const [search, setSearch] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  return {
    ...select(items, { ...options, search, pageIndex }),
    search,
    setSearch: (value) => {
      setSearch(value);
      setPageIndex(0);
    },
    setPageIndex,
  };
}
