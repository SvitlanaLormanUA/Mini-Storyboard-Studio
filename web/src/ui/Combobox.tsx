import { Check, ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import { select } from "./select.ts";
import { Button } from "./shadcn/button.tsx";
import { cn } from "./shadcn/cn.ts";
import { Command, CommandInput, CommandItem, CommandList } from "./shadcn/command.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "./shadcn/popover.tsx";

export interface Option {
  /** Not empty: an empty value can't be highlighted from the keyboard. */
  value: string;
  label: string;
}

interface Props {
  options: Option[];
  value: string | null;
  onChange: (value: string) => void;
  /** Name for screen readers. */
  label: string;
  placeholder?: string;
  canSearch?: boolean;
  /** Offers to add what was typed; `onChange` then gets the text itself. Needs `canSearch`. */
  creatable?: boolean;
  className?: string;
}

/** More rows than this are not worth scrolling: typing is faster. */
const MAX_SHOWN = 50;

/** Drop-down list with an optional search: Popover + Command from shadcn/ui. */
export function Combobox({
  options,
  value,
  onChange,
  label,
  placeholder = "",
  canSearch = false,
  creatable = false,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { data: shown, total } = select(options, {
    search,
    text: (o) => o.label,
    pageSize: MAX_SHOWN,
  });
  const typed = search.trim();
  const canCreate =
    creatable &&
    typed !== "" &&
    !options.some((o) => o.label.toLowerCase() === typed.toLowerCase());
  const current = options.find((o) => o.value === value);

  const input = (
    <CommandInput
      placeholder={creatable ? "Пошук або нове ім'я" : "Пошук"}
      maxLength={creatable ? 40 : undefined}
      aria-label={label}
      readOnly={!canSearch}
      value={search}
      onValueChange={setSearch}
    />
  );

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setSearch("");
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn("w-full justify-between px-3 font-normal", className)}
          aria-label={`${label}: ${current?.label ?? placeholder}`}
        >
          <span className={cn("truncate", !current && "text-muted-foreground")}>
            {current?.label ?? placeholder}
          </span>
          <ChevronDown aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-auto max-w-96 min-w-(--radix-popover-trigger-width) p-0"
      >
        <Command shouldFilter={false} label={label} defaultValue={value ?? undefined}>
          {/* Holds the focus and the keys, so without a search it is hidden, not removed. */}
          {canSearch ? input : <div className="sr-only">{input}</div>}
          <CommandList className="p-1">
            {shown.map((option) => (
              <CommandItem
                key={option.value}
                value={option.value}
                onSelect={() => {
                  setOpen(false);
                  if (option.value !== value) onChange(option.value);
                }}
              >
                <Check className={cn("size-3", option.value !== value && "invisible")} />
                <span className="min-w-0 wrap-anywhere">{option.label}</span>
              </CommandItem>
            ))}
            {total > shown.length && (
              <p className="px-2 py-1.5 text-xs text-muted-foreground">
                Ще {total - shown.length}. Уточніть пошук
              </p>
            )}
            {canCreate && (
              <CommandItem
                value={`new:${typed}`}
                onSelect={() => {
                  setOpen(false);
                  onChange(typed);
                }}
              >
                <Plus className="size-3" />
                <span className="min-w-0 wrap-anywhere">Додати «{typed}»</span>
              </CommandItem>
            )}
            {shown.length === 0 && !canCreate && (
              <p className="py-2 text-center text-sm text-muted-foreground">Нічого не знайдено</p>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
