import { Link } from "@tanstack/react-router";
import { Calendar, Film, Play } from "lucide-react";
import type { Analysis } from "@/lib/demo/types";
import { THUMBS, formatDate, formatDuration } from "@/lib/spovio";
import { StatusBadge } from "./StatusBadge";
import { cn } from "@/lib/utils";

export function VideoCard({
  analysis,
  playerName,
  className,
}: {
  analysis: Analysis;
  playerName?: string | undefined;
  className?: string;
}) {
  return (
    <Link
      to="/analyses/$id"
      params={{ id: analysis.id }}
      className={cn(
        "group panel flex flex-col overflow-hidden p-2 transition-shadow hover:shadow-lift focus-visible:shadow-lift",
        className,
      )}
    >
      <div className="relative aspect-[16/10] overflow-hidden rounded-2xl">
        <img
          src={THUMBS[analysis.thumb]}
          alt=""
          loading="lazy"
          className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <span className="bg-scrim absolute inset-0" />
        <span className="absolute top-2 left-2">
          <StatusBadge status={analysis.status} />
        </span>
        <span className="absolute right-2 bottom-2 rounded-full bg-court-deep/80 px-2 py-0.5 text-[11px] font-medium text-court-foreground tabular">
          {formatDuration(analysis.durationS)}
        </span>
        <span className="absolute inset-0 m-auto flex size-11 items-center justify-center rounded-full bg-ball text-ball-foreground opacity-0 transition-opacity group-hover:opacity-100">
          <Play className="size-4 fill-current" aria-hidden="true" />
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 px-2 pt-3 pb-2">
        <p className="line-clamp-2 text-sm leading-snug font-medium">{analysis.title}</p>
        {playerName ? <p className="text-xs text-muted-foreground">{playerName}</p> : null}
        <div className="mt-auto flex items-center gap-3 pt-1 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Calendar className="size-3" aria-hidden="true" />
            {formatDate(analysis.createdAt)}
          </span>
          {analysis.fiabilite != null ? (
            <span className="tabular">Fiab. {analysis.fiabilite}%</span>
          ) : null}
          {analysis.score != null ? (
            <span className="inline-flex items-center gap-1 font-medium text-foreground tabular">
              <Film className="size-3" aria-hidden="true" />
              {analysis.score}/100
            </span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}
