import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/spovio/UserAvatar";
import { fiabiliteTone, formatDate, LEVEL_LABEL, WORKFLOW_LABEL } from "@/lib/spovio";
import type { RosterPlayer, WorkflowStatus } from "@/lib/demo/types";
import { cn } from "@/lib/utils";

/** Badge de fiabilité : aucune valeur affichée si le pipeline n'a rien mesuré. */
export function FiabiliteBadge({
  value,
  compact = false,
}: {
  value: number | null;
  compact?: boolean;
}) {
  if (value == null) return null;
  return (
    <Badge variant={fiabiliteTone(value)} className="tabular">
      {compact ? `${value} % fiable` : `Fiabilité ${value}/100`}
    </Badge>
  );
}

export function CoachStat({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number | null;
  hint?: string;
}) {
  return (
    <section className="panel p-5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-4xl tabular">{value ?? "—"}</p>
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </section>
  );
}

export function PlayerCard({ player }: { player: RosterPlayer }) {
  return (
    <Link
      to="/coach/joueurs/$pid"
      params={{ pid: player.id }}
      className="panel group flex flex-col gap-3 p-5 transition-shadow hover:shadow-lift"
    >
      <div className="flex items-start gap-3">
        <UserAvatar name={player.fullName} size="md" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{player.fullName}</p>
          <p className="truncate text-xs text-muted-foreground">{player.email || "Sans e-mail"}</p>
        </div>
        <ArrowUpRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="rounded-full bg-surface px-2.5 py-1">{LEVEL_LABEL[player.level]}</span>
        <span className="tabular">
          {player.analyses} analyse{player.analyses > 1 ? "s" : ""}
        </span>
        <FiabiliteBadge value={player.fiabilite} compact />
      </div>
      <p className="text-xs text-muted-foreground">
        Dernière analyse : {player.lastAnalysisAt ? formatDate(player.lastAnalysisAt) : "aucune"}
      </p>
    </Link>
  );
}

export function StatutTravail({ statut }: { statut: WorkflowStatus | null | undefined }) {
  if (!statut) return null;
  return (
    <Badge variant="outline" className={cn(statut === "a_revoir" && "text-clay")}>
      {WORKFLOW_LABEL[statut]}
    </Badge>
  );
}
