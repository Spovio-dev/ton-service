import { ETAPES } from "@/lib/spovio";
import type { EtapeResult } from "@/lib/demo/types";
import { cn } from "@/lib/utils";

/** Compact 8-bar view of stage scores, colors fixed per stage. */
export function EtapeStrip({
  etapes,
  className,
  tall = false,
}: {
  etapes: EtapeResult[];
  className?: string;
  tall?: boolean;
}) {
  return (
    <div
      className={cn("flex items-end gap-1", tall ? "h-20" : "h-8", className)}
      role="img"
      aria-label={etapes.map((e, i) => `${ETAPES[i]?.nom} ${e.score ?? "non noté"}`).join(", ")}
    >
      {ETAPES.map((et, i) => {
        const s = etapes[i]?.score;
        return (
          <span
            key={et.n}
            className="flex-1 rounded-full opacity-90"
            style={{
              height: s == null ? "18%" : `${Math.max(14, s)}%`,
              background: s == null ? "var(--muted)" : et.color,
            }}
          />
        );
      })}
    </div>
  );
}

export function EtapeDot({ n, className }: { n: number; className?: string }) {
  const et = ETAPES[n - 1];
  return (
    <span
      className={cn(
        "inline-flex size-7 items-center justify-center rounded-full text-xs font-semibold text-court-deep",
        className,
      )}
      style={{ background: et?.color }}
      aria-hidden="true"
    >
      {n}
    </span>
  );
}
