import { type ReactNode, useEffect, useRef, useState } from "react";
import { hueStyle } from "./participants.ts";

/** A small ring of light that stands in for a character where a live one would be too much. */
export const Orb = ({ hue }: { hue: number }) => <span className="orb" style={hueStyle(hue)} />;

type PopoverProps = {
  /** What the button shows. */
  label: ReactNode;
  /** The button's name for screen readers and its tooltip. */
  title: string;
  className?: string;
  align?: "start" | "end";
  /** The panel. It gets a function that closes it. */
  children: (close: () => void) => ReactNode;
};

/** A button that opens a small panel beneath it. A click outside or Escape closes it. */
export function Popover({ label, title, className, align = "end", children }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="popover" ref={root}>
      <button
        type="button"
        className={className}
        title={title}
        aria-label={title}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {label}
      </button>
      {open && (
        <div className="popover-panel" data-align={align}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];
const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto", style: "short" });

/** "5 min. ago", "yesterday". */
export function ago(iso: string) {
  const diff = new Date(iso).getTime() - Date.now();
  for (const [unit, size] of UNITS) {
    if (Math.abs(diff) >= size) return relative.format(Math.round(diff / size), unit);
  }
  return "just now";
}
