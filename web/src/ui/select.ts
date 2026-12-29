export interface SelectOpts<T> {
  /** Text the search looks in. */
  text: (item: T) => string;
  search?: string;
  filter?: ((item: T) => boolean) | undefined;
  pageIndex?: number;
  /** -1 = everything on one page. */
  pageSize?: number;
}

export interface Selection<T> {
  data: T[];
  /** Matches on all pages. */
  total: number;
  pageIndex: number;
  pageCount: number;
  /** -1 = everything on one page. */
  pageSize: number;
}

/** Search, filter and pagination: the same rules for DataList, DataCards and Combobox. */
export function select<T>(items: T[], opts: SelectOpts<T>): Selection<T> {
  const { text, search = "", filter, pageIndex = 0, pageSize = -1 } = opts;
  const query = search.trim().toLowerCase();
  const found = items.filter(
    (item) => (!filter || filter(item)) && text(item).toLowerCase().includes(query),
  );
  const total = found.length;
  if (pageSize < 1) return { data: found, total, pageIndex: 0, pageCount: 1, pageSize: -1 };

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  // The list may shrink while the last page is open.
  const page = Math.min(Math.max(0, pageIndex), pageCount - 1);
  return {
    data: found.slice(page * pageSize, (page + 1) * pageSize),
    total,
    pageIndex: page,
    pageCount,
    pageSize,
  };
}
