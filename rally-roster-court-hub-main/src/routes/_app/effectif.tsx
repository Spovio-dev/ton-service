import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Search, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/spovio/PageHeader";
import { EmptyState } from "@/components/spovio/EmptyState";
import { UserAvatar } from "@/components/spovio/UserAvatar";
import { FiabiliteBadge } from "@/components/spovio/coach";
import { useDemo } from "@/lib/demo/store";
import { formatDate, LEVEL_LABEL } from "@/lib/spovio";

export const Route = createFileRoute("/_app/effectif")({
  head: () => ({
    meta: [
      { title: "Effectif — Spovio" },
      {
        name: "description",
        content: "Fiches publiques des joueurs de l'effectif Spovio.",
      },
    ],
  }),
  component: Effectif,
});

function Effectif() {
  const { roster, isAdmin, isCoach } = useDemo();
  const navigate = useNavigate();
  const [q, setQ] = useState("");

  // L'effectif complet n'appartient pas au compte joueur : on le renvoie chez lui.
  useEffect(() => {
    if (!isAdmin && !isCoach) void navigate({ to: "/tableau-de-bord", replace: true });
  }, [isAdmin, isCoach, navigate]);
  const joueurs = useMemo(() => {
    const recherche = q.trim().toLowerCase();
    return roster
      .filter(
        (p) =>
          !recherche ||
          p.fullName.toLowerCase().includes(recherche) ||
          (p.club ?? "").toLowerCase().includes(recherche),
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [roster, q]);

  if (!isAdmin && !isCoach) return null;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Effectif" title="Joueurs Spovio">
        Fiches de l'effectif. Les notes techniques et les vidéos privées restent réservées au coach
        référent et à l'admin.
      </PageHeader>

      <div className="panel p-3">
        <div className="relative">
          <Search
            className="absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Rechercher un joueur ou un club"
            className="pl-10"
            aria-label="Rechercher un joueur"
          />
        </div>
      </div>

      {joueurs.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {joueurs.map((p) => (
            <section key={p.id} className="panel flex flex-col gap-3 p-5">
              <div className="flex items-start gap-3">
                <UserAvatar name={p.fullName} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{p.fullName}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {LEVEL_LABEL[p.level]} · {p.club ?? "Sans club"}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="tabular">
                  {p.analyses} analyse{p.analyses > 1 ? "s" : ""}
                </span>
                <FiabiliteBadge value={p.fiabilite} compact />
              </div>
              <p className="text-xs text-muted-foreground">
                Dernière analyse : {p.lastAnalysisAt ? formatDate(p.lastAnalysisAt) : "aucune"}
              </p>
              {p.coachName ? (
                <p className="text-xs text-muted-foreground">Coach référent : {p.coachName}</p>
              ) : null}
            </section>
          ))}
        </div>
      ) : (
        <EmptyState icon={Users} title="Aucun joueur">
          L'effectif n'est pas encore disponible.
        </EmptyState>
      )}
    </div>
  );
}
