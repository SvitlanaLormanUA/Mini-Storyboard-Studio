import type { ReactNode } from "react";

interface Props {
  tone?: "warning" | "error";
  children: ReactNode;
}

export function Notice({ tone = "warning", children }: Props) {
  const border = tone === "error" ? "border-red-700 dark:border-red-500" : "border-amber-500";
  return (
    <div
      role={tone === "error" ? "alert" : undefined}
      className={`rounded-md border border-l-4 bg-card px-4 py-3 shadow-sm ${border}`}
    >
      {children}
    </div>
  );
}
