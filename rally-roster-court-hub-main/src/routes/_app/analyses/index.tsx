import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Clapperboard, PlusCircle, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/spovio/PageHeader";
import { VideoCard } from "@/components/spovio/VideoCard";
import { EmptyState } from "@/components/spovio/EmptyState";
import { useDemo } from "@/lib/demo/store";
import { STATUS_LABEL } from "@/lib/spovio";
import type { AnalysisStatus } from "@/lib/demo/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/analyses/")({
  head: () => ({
    meta: [
      { title: "Analyses de service — Spovio" },
      {
        name: "description",
        content: "Toutes les vidéos de service envoyées et leurs résultats en 8 étapes.",
      },
      { property: "og:title", content: "Analyses de service — Spovio" },
      { property: "og:description", content: "Toutes les vidéos de service et leurs résultats." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AnalysesList,
});

const FILTERS: ("toutes" | AnalysisStatus)[] = [
  "toutes",
  "en_attente",
  "en_analyse",
  "terminee",
  "erreur",
];

function AnalysesList() {
  const { state, isAdmin } = useDemo();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("toutes");
  const [q, setQ] = useState("");

  const names = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a.fullName])),
    [state.accounts],
  );
  // Le backend (/api/me/sessions) a déjà filtré selon le rôle : joueur, coach
  // ou admin. Une séance importée par un coach appartient à la fiche du joueur,
  // pas à son compte, donc un filtre userId côté frontal la masquerait.
  const base = state.analyses;
  const list = base
    .filter((a) => filter === "toutes" || a.status === filter)
    .filter((a) => {
      const s = q.trim().toLowerCase();
      return (
        !s ||
        a.title.toLowerCase().includes(s) ||
        (names.get(a.userId) ?? "").toLowerCase().includes(s)
      );
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={isAdmin ? "Admin" : "Mon espace"}
        title={isAdmin ? "Toutes les analyses" : "Mes analyses"}
        actions={
          !isAdmin ? (
            <Button asChild variant="clay">
              <Link to="/analyses/nouvelle">
                <PlusCircle /> Nouvelle analyse
              </Link>
            </Button>
          ) : null
        }
      >
        {isAdmin
          ? "Ouvre une analyse en attente pour saisir les scores des 8 étapes."
          : "Chaque vidéo envoyée, son statut et son score."}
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
            placeholder={isAdmin ? "Rechercher un titre ou un joueur" : "Rechercher un titre"}
            className="pl-10"
            aria-label="Rechercher"
          />
        </div>
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Filtrer par statut">
          {FILTERS.map((f) => {
            const count = f === "toutes" ? base.length : base.filter((a) => a.status === f).length;
            return (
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
                {f === "toutes" ? "Toutes" : STATUS_LABEL[f]}{" "}
                <span className="opacity-60 tabular">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {list.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {list.map((a) => (
            <VideoCard
              key={a.id}
              analysis={a}
              playerName={isAdmin ? names.get(a.userId) : undefined}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={Clapperboard}
          title={base.length ? "Aucun résultat" : "Aucune analyse pour l'instant"}
          action={
            !isAdmin && !base.length ? (
              <Button asChild variant="clay">
                <Link to="/analyses/nouvelle">Envoyer ma première vidéo</Link>
              </Button>
            ) : null
          }
        >
          {base.length
            ? "Change le filtre ou la recherche."
            : "Filme ton service de profil, joueur entier dans le cadre."}
        </EmptyState>
      )}
    </div>
  );
}
