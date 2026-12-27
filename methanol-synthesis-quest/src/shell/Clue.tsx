import { useEffect, useRef, useState } from "react";
import microcopy from "../data/MSQ_UI_Microcopy_and_Hints.json";
import { CLUE_DELAY_MS, unitClue } from "../quest/clues";
export interface ClueProps { tag: string; layer?: "surface" | "intermediate" | "deep_math"; }
// Quick Clue: on devices with a fine pointer and hover, the clue opens
// after a 350 ms hover; on touch, the ? button toggles it (tap-to-peek
// parity). It dismisses on outside tap, Escape, scroll and resize.
export function Clue(props: ClueProps) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const text = unitClue(props.tag, props.layer ?? "surface");
  const label: string = (microcopy as any).shell_chrome.quest_controls.touch_clue_button;
  useEffect(() => {
    if (!open) return;
    const dismiss = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e: Event) => { if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) setOpen(false); };
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [open ]);
  if (!text) return null;
  const fineHover = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  return (
    <span ref={rootRef} className="msq-clue" data-testid={"clue-" + props.tag}
      onMouseEnter={() => { if (fineHover) { timer.current = setTimeout(() => setOpen(true), CLUE_DELAY_MS); } }}
      onMouseLeave={() => { if (timer.current) clearTimeout(timer.current); setOpen(false); }}>
      <button type="button" data-testid={"clue-button-" + props.tag} aria-label={"Clue for " + props.tag} title={"Clue for " + props.tag} onClick={() => setOpen(!open)}>? Clue</button>
      {open ? <span role="tooltip" data-testid="clue-popover" className="msq-clue-popover">{text}</span> : null}
    </span>
  );
}
export default Clue;
