import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowRight, Bell, Plus, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/spovio/PageHeader";
import { EmptyState } from "@/components/spovio/EmptyState";
import { PlayerCard, CoachStat, FiabiliteBadge } from "@/components/spovio/coach";
import { useDemo, useMe } from "@/lib/demo/store";
import { api, apiMessage } from "@/lib/api";
import { formatDate } from "@/lib/spovio";
import type { CoachInboxItem, CoachOverview, RosterPlayer } from "@/lib/demo/types";

export const Route = createFileRoute("/_app/coach/")({
  head: () => ({
    meta: [
      { title: "Tableau de bord coach — Spovio" },
      {
        name: "description",
        content: "Tes joueurs, tes analyses reçues et la fiabilité des mesures.",
      },
    ],
  }),
  component: CoachDashboard,
});

function CoachDashboard() {
  const me = useMe();
  const { refresh } = useDemo();
  const [overview, setOverview] = useState<CoachOverview | null>(null);
  const [players, setPlayers] = useState<RosterPlayer[]>([]);
  const [inbox, setInbox] = useState<CoachInboxItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let actif = true;
    Promise.all([api.coachOverview(), api.coachPlayers(), api.coachInbox(), refresh()])
      .then(([o, p, i]) => {
        if (!actif) return;
        setOverview(o);
        setPlayers(p);
        setInbox(i);
      })
      .catch((err) => actif && setError(apiMessage(err)));
    return () => {
      actif = false;
    };
  }, [refresh]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Espace coach"
        title={`Bonjour ${me.fullName.split(" ")[0]}`}
        actions={
          <Button asChild variant="clay">
            <Link to="/coach/seances">
              <Plus /> Importer une séance
            </Link>
          </Button>
        }
      >
        Un seul endroit pour tes joueurs, les vidéos envoyées et les résultats en 8 étapes.
      </PageHeader>

      {error ? (
        <p role="alert" className="panel bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <CoachStat label="Joueurs suivis" value={overview?.players ?? players.length} />
        <CoachStat label="Analyses reçues" value={overview?.analyses ?? null} />
        <CoachStat label="En attente de traitement" value={overview?.pending ?? null} />
        <CoachStat
          label="Fiabilité moyenne"
          value={overview?.fiabilite != null ? `${overview.fiabilite}/100` : null}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-2xl">Mes joueurs</h2>
            <Button asChild variant="ghost" size="sm">
              <Link to="/coach/joueurs">
                Tout voir <ArrowRight />
              </Link>
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {players.slice(0, 4).map((p) => (
              <PlayerCard key={p.id} player={p} />
            ))}
          </div>
          {!players.length ? (
            <EmptyState icon={Users} title="Aucun joueur rattaché">
              Ajoute un joueur depuis « Mes joueurs » : tu deviens son coach référent.
            </EmptyState>
          ) : null}
        </section>

        <section className="panel space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-2xl">
              <Bell className="size-5 text-clay" aria-hidden="true" /> Boîte de réception
            </h2>
            <span className="rounded-full bg-court px-2.5 py-1 text-xs text-court-foreground tabular">
              {inbox.length}
            </span>
          </div>
          {inbox.length ? (
            <ul className="grid max-h-96 gap-2 overflow-y-auto pr-1">
              {inbox.slice(0, 8).map((item) => (
                <li key={item.id} className="rounded-2xl bg-surface p-3">
                  <Link
                    to="/analyses/$id"
                    params={{ id: item.id }}
                    className="text-sm font-medium hover:underline"
                  >
                    {item.title}
                  </Link>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.playerName ?? "Joueur non rattaché"} · {formatDate(item.date)}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <FiabiliteBadge value={item.fiabilite} compact />
                    {item.statut ? (
                      <span className="rounded-full bg-mint-soft px-2 py-0.5 text-[11px] text-court">
                        {item.statut}
                      </span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Aucune analyse reçue pour l'instant.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
