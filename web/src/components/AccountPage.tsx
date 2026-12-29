import type { ReactNode } from "react";
import { ThemeButton } from "./ThemeButton.tsx";

interface Props {
  title: string;
  hint: string;
  children: ReactNode;
}

/** The frame of every page that is seen without the studio. */
export function AccountPage({ title, hint, children }: Props) {
  return (
    <>
      <header className="flex min-h-14 items-center justify-between px-4 py-2 md:px-7">
        <span className="font-semibold">Mini Storyboard Studio</span>
        <ThemeButton />
      </header>
      <main className="mx-auto grid max-w-sm gap-6 px-4 pt-16">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="mt-1 text-muted-foreground">{hint}</p>
        </div>
        {children}
      </main>
    </>
  );
}
