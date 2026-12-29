import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { plural } from "../text.ts";
import { Button } from "./shadcn/button.tsx";
import { Input } from "./shadcn/input.tsx";
import type { DataView } from "./useDataView.ts";

interface Props {
  view: DataView<unknown>;
  searchLabel: string;
  /** What is counted, in the forms for "з 1 …", "з 2 …", "з 5 …". */
  nouns: [one: string, few: string, many: string];
  /** Extra filters next to the search. */
  children?: ReactNode;
}

/** Search, filters, "1-12 з 14" and pages above a DataList or DataCards. */
export function TopBar({ view, searchLabel, nouns, children }: Props) {
  const { search, setSearch, total, data, pageIndex, pageSize } = view;
  const first = pageSize > 0 ? pageIndex * pageSize + 1 : 1;
  const range = total > 0 ? `${first}-${first + data.length - 1} з ` : "";
  return (
    <div className="@container">
      <div className="flex flex-wrap items-center gap-2 py-2">
        <div className="relative min-w-28 flex-1 @lg:max-w-40">
          <Search
            className="pointer-events-none absolute inset-y-0 left-3 my-auto size-3.5 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            className="pr-2 pl-8"
            placeholder="Пошук"
            aria-label={searchLabel}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {children}
        <div className="ml-auto flex flex-wrap items-center gap-x-2 text-muted-foreground tabular-nums">
          <span role="status" className="sr-only @lg:not-sr-only">
            {range}
            {plural(total, ...nouns)}
          </span>
          {pageSize > 0 && <Pages view={view} />}
        </div>
      </div>
    </div>
  );
}

/** ‹ Сторінка [1] з 2 ›. A click on the number lets you type another one. */
function Pages({ view: { pageIndex, pageCount, setPageIndex } }: { view: DataView<unknown> }) {
  const [typed, setTyped] = useState<string | null>(null);

  const goToTyped = () => {
    const page = Number(typed);
    if (Number.isInteger(page) && page >= 1 && page <= pageCount) setPageIndex(page - 1);
    setTyped(null);
  };

  return (
    <nav className="flex items-center gap-1" aria-label="Сторінки">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Попередня сторінка"
        disabled={pageIndex === 0}
        onClick={() => setPageIndex(pageIndex - 1)}
      >
        <ChevronLeft />
      </Button>
      <span className="hidden @lg:inline">Сторінка</span>
      {typed === null ? (
        <Button
          type="button"
          variant="outline"
          className="size-7 p-0 text-foreground"
          aria-label={`Сторінка ${pageIndex + 1} з ${pageCount}. Перейти до іншої`}
          onClick={() => setTyped(String(pageIndex + 1))}
        >
          {pageIndex + 1}
        </Button>
      ) : (
        <Input
          autoFocus
          inputMode="numeric"
          className="h-7 w-10 p-1 text-center"
          aria-label="Номер сторінки"
          value={typed}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={goToTyped}
          onKeyDown={(e) => {
            if (e.key === "Enter") goToTyped();
            if (e.key === "Escape") setTyped(null);
          }}
        />
      )}
      <span>з {pageCount}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label="Наступна сторінка"
        disabled={pageIndex === pageCount - 1}
        onClick={() => setPageIndex(pageIndex + 1)}
      >
        <ChevronRight />
      </Button>
    </nav>
  );
}

export function NothingFound() {
  return (
    <p className="flex h-24 items-center justify-center gap-1.5 text-muted-foreground">
      <Search className="size-5" aria-hidden="true" />
      Нічого не знайдено
    </p>
  );
}
