"use client";
import { useId, useMemo } from "react";
import type { Crop } from "@/lib/types";

/**
 * Shows only the eyes area of a photo (or the full photo). The crop is in fractions of the image.
 * Drawn as an SVG with a viewBox on the crop, so it always keeps the photo's real proportions:
 * if the space given is a different shape, the eyes are centred, never stretched.
 */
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
  const clipId = useId();
  if (!url) return <div className={`rounded-2xl bg-black/40 ${className}`} />;
  if (full) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" className={`rounded-2xl object-contain ${className}`} />;
  }
  const c = crop.w > 0 && crop.h > 0 ? crop : { x: 0, y: 0, w: 1, h: 1 };
  const x = c.x * imgW;
  const y = c.y * imgH;
  const w = c.w * imgW;
  const h = c.h * imgH;
  const radius = Math.min(w, h) * 0.08;
  return (
    <svg
      viewBox={`${x} ${y} ${w} ${h}`}
      preserveAspectRatio="xMidYMid meet"
      className={`block drop-shadow-[0_0_40px_rgba(0,0,0,0.6)] ${className}`}
      role="img"
      aria-label="Eyes"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x={x} y={y} width={w} height={h} rx={radius} />
        </clipPath>
      </defs>
      <image href={url} x={0} y={0} width={imgW} height={imgH} clipPath={`url(#${clipId})`} />
    </svg>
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

/** Loading state: a pair of eyes looking around inside a spinning gold ring, with bouncing baubles. */
export function Loader({ label = "Loading", size = 120, className = "" }: { label?: string; size?: number; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={`flex flex-col items-center gap-4 ${className}`}>
      <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" className="drop-shadow-[0_0_24px_rgba(212,175,55,0.35)]">
        <circle cx="60" cy="60" r="55" fill="none" stroke="rgba(212,175,55,0.15)" strokeWidth="4" />
        <circle
          className="loader-ring"
          cx="60"
          cy="60"
          r="55"
          fill="none"
          stroke="#D4AF37"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray="90 256"
        />
        <circle
          className="loader-ring loader-ring-slow"
          cx="60"
          cy="60"
          r="47"
          fill="none"
          stroke="#C8343B"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="4 10"
          opacity="0.8"
        />
        <g className="loader-eyes">
          <ellipse cx="44" cy="60" rx="13" ry="15" fill="#F5F1E6" />
          <ellipse cx="76" cy="60" rx="13" ry="15" fill="#F5F1E6" />
          <g className="loader-pupils">
            <circle cx="44" cy="62" r="6" fill="#0B1F1A" />
            <circle cx="76" cy="62" r="6" fill="#0B1F1A" />
            <circle cx="46" cy="59.5" r="1.8" fill="#F5F1E6" />
            <circle cx="78" cy="59.5" r="1.8" fill="#F5F1E6" />
          </g>
        </g>
      </svg>
      <div className="flex items-end gap-2">
        <span className="font-display text-xl font-bold tracking-wide opacity-90">{label}</span>
        <span className="flex gap-1 pb-2">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className="loader-dot block h-2 w-2 rounded-full"
              style={{ background: baubleColour(i), animationDelay: `${i * 0.15}s` }}
            />
          ))}
        </span>
      </div>
    </div>
  );
}
