import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const DAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function startOfWeek(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - dow);
  return x;
}

const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** v22-style week strip; dots = number of analyses that day (max 3). */
export function WeekCalendar({
  dates,
  onSelect,
  selected,
}: {
  dates: string[];
  onSelect?: (d: Date) => void;
  selected?: Date | null;
}) {
  const [offset, setOffset] = useState(0);
  const today = new Date();
  const start = useMemo(() => {
    const s = startOfWeek(today);
    s.setDate(s.getDate() + offset * 7);
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offset]);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const iso of dates) {
      const k = key(new Date(iso));
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [dates]);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const title = days[3]!.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

  return (
    <section aria-label="Calendrier des séances">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-2xl capitalize md:text-3xl">{title}</h2>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => setOffset((o) => o - 1)}
            aria-label="Semaine précédente"
          >
            <ChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            onClick={() => setOffset((o) => o + 1)}
            aria-label="Semaine suivante"
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      <ol className="mt-4 grid grid-cols-7 gap-1">
        {days.map((d, i) => {
          const isToday = key(d) === key(today);
          const isSel = selected ? key(d) === key(selected) : false;
          const n = counts.get(key(d)) ?? 0;
          return (
            <li key={key(d)}>
              <button
                type="button"
                onClick={() => onSelect?.(d)}
                aria-label={`${d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })}, ${n} analyse${n > 1 ? "s" : ""}`}
                aria-pressed={isSel}
                className={cn(
                  "flex h-[4.5rem] w-full flex-col items-center justify-center gap-1 rounded-2xl text-sm transition-colors",
                  isToday ? "bg-court text-court-foreground shadow-lift" : "hover:bg-card",
                  isSel && !isToday && "bg-card shadow-soft",
                )}
              >
                <span
                  className={cn(
                    "text-[11px]",
                    isToday ? "text-court-muted" : "text-muted-foreground",
                  )}
                >
                  {DAYS[i]}
                </span>
                <span className="font-semibold tabular">{d.getDate()}</span>
                <span className="flex h-1.5 gap-0.5">
                  {Array.from({ length: Math.min(3, n) }).map((_, j) => (
                    <span
                      key={j}
                      className={cn("size-1.5 rounded-full", isToday ? "bg-ball" : "bg-mint")}
                    />
                  ))}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
