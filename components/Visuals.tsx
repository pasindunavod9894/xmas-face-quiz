"use client";
import { useMemo } from "react";
import type { Crop } from "@/lib/types";

/** Shows only the eyes area of a photo (or the full photo). The crop is in fractions of the image. */
export function EyesImage({
  url,
  crop,
  imgW,
  imgH,
  full,
  className = "",
}: {
  url: string | null;
  crop: Crop;
  imgW: number;
  imgH: number;
  full?: boolean;
  className?: string;
}) {
  if (!url) return <div className={`rounded-2xl bg-black/40 ${className}`} />;
  if (full) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className={`rounded-2xl object-contain ${className}`} />;
  }
  const c = crop.w > 0 && crop.h > 0 ? crop : { x: 0, y: 0, w: 1, h: 1 };
  const posX = c.w < 1 ? (c.x / (1 - c.w)) * 100 : 0;
  const posY = c.h < 1 ? (c.y / (1 - c.h)) * 100 : 0;
  return (
    <div
      className={`rounded-2xl bg-no-repeat shadow-[0_0_60px_rgba(0,0,0,0.6)] ${className}`}
      style={{
        aspectRatio: `${c.w * imgW} / ${c.h * imgH}`,
        backgroundImage: `url("${url}")`,
        backgroundSize: `${100 / c.w}% ${100 / c.h}%`,
        backgroundPosition: `${posX}% ${posY}%`,
      }}
    />
  );
}

/** Gold ring that drains as time runs out. */
export function Ring({ msLeft, totalMs, size = 160 }: { msLeft: number; totalMs: number; size?: number }) {
  const r = 44;
  const circ = 2 * Math.PI * r;
  const f = Math.max(0, Math.min(1, msLeft / totalMs));
  const secs = Math.ceil(Math.max(0, msLeft) / 1000);
  const urgent = secs <= 10;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={urgent && secs > 0 ? "pulse" : ""}>
      <circle cx="50" cy="50" r={r} fill="rgba(0,0,0,0.35)" stroke="rgba(245,241,230,0.12)" strokeWidth="6" />
      <circle
        cx="50"
        cy="50"
        r={r}
        fill="none"
        stroke={urgent ? "#E0474C" : "#D4AF37"}
        strokeWidth="6"
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={circ * (1 - f)}
        transform="rotate(-90 50 50)"
        style={{ transition: "stroke-dashoffset 0.2s linear" }}
      />
      <text x="50" y="50" textAnchor="middle" dominantBaseline="central" fill="#F5F1E6" fontSize="34" fontFamily="var(--font-display)" fontWeight="700">
        {secs}
      </text>
    </svg>
  );
}

/** Small seeded random generator, so the snow looks the same on the server and in the browser. */
function seeded(seed: number) {
  let t = seed;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Slow falling snow. */
export function Snow({ count = 45 }: { count?: number }) {
  const flakes = useMemo(() => {
    const rand = seeded(count * 7919);
    return Array.from({ length: count }, () => ({
      left: rand() * 100,
      size: 2 + rand() * 5,
      dur: 9 + rand() * 12,
      delay: -rand() * 20,
      drift: (rand() - 0.5) * 80,
    }));
  }, [count]);
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
      {flakes.map((f, i) => (
        <span
          key={i}
          className="snowflake"
          style={
            {
              left: `${f.left}%`,
              width: f.size,
              height: f.size,
              animationDuration: `${f.dur}s`,
              animationDelay: `${f.delay}s`,
              "--drift": `${f.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}

export const BAUBLES = ["#C8343B", "#D4AF37", "#2E8B57", "#8FC8E8", "#8E4585"];
export function baubleColour(i: number) {
  return BAUBLES[i % BAUBLES.length];
}
