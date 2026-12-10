import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Clapperboard, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/spovio/PageHeader";
import { VideoCard } from "@/components/spovio/VideoCard";
import { EmptyState } from "@/components/spovio/EmptyState";
import { useDemo } from "@/lib/demo/store";
import { STATUS_LABEL } from "@/lib/spovio";
import type { AnalysisStatus } from "@/lib/demo/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/coach/videos")({
  head: () => ({
    meta: [{ title: "Vidéos analysées — Spovio" }],
  }),
  component: CoachVideos,
});

const FILTERS: ("toutes" | AnalysisStatus)[] = [
  "toutes",
  "en_attente",
  "en_analyse",
  "terminee",
  "erreur",
];

function CoachVideos() {
  const { state, roster } = useDemo();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("toutes");
  const [q, setQ] = useState("");

  const noms = useMemo(() => new Map(roster.map((p) => [p.userId, p.fullName])), [roster]);
  const list = useMemo(() => {
    const search = q.trim().toLowerCase();
    return state.analyses
      .filter((a) => filter === "toutes" || a.status === filter)
      .filter(
        (a) =>
          !search ||
          a.title.toLowerCase().includes(search) ||
          (noms.get(a.userId) ?? "").toLowerCase().includes(search),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [state.analyses, filter, q, noms]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Espace coach" title="Vidéos analysées">
        Vidéos de tes joueurs et séances que tu as importées, avec le statut et la fiabilité des
        mesures.
      </PageHeader>

      <div className="panel flex flex-col gap-3 p-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search
            className="absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher une vidéo ou un joueur"
            className="pl-10"
            aria-label="Rechercher"
          />
        </div>
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Filtrer par statut">
          {FILTERS.map((f) => (
            <button
              key={f}
              role="tab"
              aria-selected={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "h-10 shrink-0 rounded-full px-4 text-sm transition-colors",
                filter === f
                  ? "bg-court text-court-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {f === "toutes" ? "Toutes" : STATUS_LABEL[f]}
            </button>
          ))}
        </div>
      </div>

      {list.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {list.map((a) => (
            <VideoCard key={a.id} analysis={a} playerName={noms.get(a.userId)} />
          ))}
        </div>
      ) : (
        <EmptyState icon={Clapperboard} title="Aucune vidéo">
          Change le filtre ou importe une séance filmée.
        </EmptyState>
      )}
    </div>
  );
}
