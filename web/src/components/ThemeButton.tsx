import { Moon, Sun } from "lucide-react";
import { useState } from "react";
import { Button } from "../ui/shadcn/button.tsx";

/** Switches light and dark. The first choice is made in index.html, from the system setting. */
export function ThemeButton() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));

  const toggle = () => {
    document.documentElement.classList.toggle("dark", !dark);
    localStorage.setItem("theme", dark ? "light" : "dark");
    setDark(!dark);
  };
  const label = dark ? "Увімкнути світлу тему" : "Увімкнути темну тему";

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      className="md:order-last"
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}
