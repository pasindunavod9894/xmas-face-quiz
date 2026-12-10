"use client";
import type { Pattern } from "@/lib/name";

type Props = {
  pattern: Pattern;
  letters: string[]; // one entry per letter box
  locked?: Set<number>; // hint boxes
  cursor?: number | null;
  onTap?: (index: number) => void;
  size?: "phone" | "screen";
  state?: "normal" | "correct" | "wrong";
};

/** The name as letter boxes, word by word (words never break across lines). */
export default function Boxes({ pattern, letters, locked, cursor, onTap, size = "phone", state = "normal" }: Props) {
  const longest = Math.max(1, ...pattern.map((w) => w.length));
  // Phone: shrink boxes so the longest word fits the width (never below 28 px).
  const phoneBox = `clamp(28px, calc((100vw - 48px) / ${longest} - 6px), 46px)`;
  const box = size === "screen" ? "clamp(36px, 4.2vw, 72px)" : phoneBox;
  let i = 0;
  return (
    <div className="flex flex-wrap justify-center gap-x-[0.9em] gap-y-3" style={{ fontSize: box }}>
      {pattern.map((word, w) => (
        <div key={w} className="flex gap-[0.12em] whitespace-nowrap">
          {word.map((cell, c) => {
            if (cell.k === "F") {
              return (
                <span key={c} className="flex items-end justify-center font-mono font-bold text-gold" style={{ width: "0.45em", height: "1em", fontSize: "1em" }}>
                  <span style={{ fontSize: "0.7em" }}>{cell.c}</span>
                </span>
              );
            }
            const idx = i++;
            const isLocked = locked?.has(idx);
            const isCursor = cursor === idx;
            const ch = letters[idx] ?? "";
            const tone =
              state === "correct"
                ? "border-emerald-400 bg-emerald-400/15"
                : state === "wrong"
                  ? "border-crimson bg-crimson/15"
                  : isLocked
                    ? "border-gold bg-gold/20 hint-pop"
                    : isCursor
                      ? "border-ivory bg-ivory/15 shadow-[0_0_0_3px_rgba(212,175,55,0.45)]"
                      : ch
                        ? "border-ivory/60 bg-ivory/10"
                        : "border-ivory/30 bg-black/20";
            return (
              <button
                key={c}
                type="button"
                tabIndex={-1}
                // Act on touch-down, not on click: on phones, the click can be lost when the keyboard starts to
                // close and the boxes move under the finger. preventDefault keeps the focus (and the keyboard)
                // on the hidden typing field.
                onPointerDown={(e) => {
                  if (!onTap) return;
                  e.preventDefault();
                  onTap(idx);
                }}
                onMouseDown={(e) => onTap && e.preventDefault()}
                className={`flex items-center justify-center rounded-[0.14em] border-2 font-mono font-bold uppercase transition-colors ${tone} ${isLocked ? "text-gold" : "text-ivory"}`}
                style={{ width: "1em", height: "1.18em" }}
                aria-label={`Letter ${idx + 1}${isLocked ? " (hint)" : ""}`}
              >
                <span style={{ fontSize: "0.62em", lineHeight: 1 }}>{ch}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}
