import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Download, FileBarChart, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/spovio/PageHeader";
import { EmptyState } from "@/components/spovio/EmptyState";
import { FiabiliteBadge, StatutTravail } from "@/components/spovio/coach";
import { useDemo } from "@/lib/demo/store";
import { api } from "@/lib/api";
import { formatDate, WORKFLOW_LABEL } from "@/lib/spovio";
import type { WorkflowStatus } from "@/lib/demo/types";

export const Route = createFileRoute("/_app/coach/rapports")({
  head: () => ({
    meta: [
      { title: "Rapports de performance — Spovio" },
      {
        name: "description",
        content: "Bilans PDF et mesures fiables des analyses de ton effectif.",
      },
    ],
  }),
  component: RapportsPerformance,
});

function RapportsPerformance() {
  const { state, roster } = useDemo();
  const [q, setQ] = useState("");
  const noms = useMemo(() => new Map(roster.map((p) => [p.userId ?? p.id, p.fullName])), [roster]);

  const rapports = useMemo(() => {
    const recherche = q.trim().toLowerCase();
    return state.analyses
      .filter((a) => a.backend && a.status === "terminee")
      .filter(
        (a) =>
          !recherche ||
          a.title.toLowerCase().includes(recherche) ||
          (noms.get(a.userId) ?? "").toLowerCase().includes(recherche),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [state.analyses, q, noms]);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Espace coach" title="Rapports de performance">
        Bilans PDF générés par le pipeline et scores saisis manuellement. Aucun score n'est calculé
        par Spovio.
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
            placeholder="Rechercher un rapport ou un joueur"
            className="pl-10"
            aria-label="Rechercher un rapport"
          />
        </div>
      </div>

      {rapports.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {rapports.map((a) => {
            const b = a.backend!;
            return (
              <section key={a.id} className="panel flex flex-col gap-3 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      to="/analyses/$id"
                      params={{ id: a.id }}
                      className="font-display text-lg hover:underline"
                    >
                      {a.title}
                    </Link>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {noms.get(a.userId) ?? "Joueur non rattaché"} · {formatDate(a.createdAt)}
                    </p>
                  </div>
                  <StatutTravail statut={a.workflowStatus as WorkflowStatus | null} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <FiabiliteBadge value={a.fiabilite} compact />
                  {a.score != null ? (
                    <span className="rounded-full bg-surface px-2.5 py-1 text-xs tabular">
                      Score saisi : {a.score}/100
                    </span>
                  ) : null}
                </div>
                <p className="text-sm text-muted-foreground">
                  {a.coachNotes ||
                    `Statut de travail : ${WORKFLOW_LABEL[a.workflowStatus ?? "brouillon"]}`}
                </p>
                <Button asChild variant="outline" className="w-fit">
                  <a href={api.bilanUrl(b.sessionId, b.videoId, true)}>
                    <Download /> Télécharger le bilan PDF
                  </a>
                </Button>
              </section>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={FileBarChart} title="Aucun rapport disponible">
          Les bilans apparaissent quand une analyse du pipeline est terminée.
        </EmptyState>
      )}
    </div>
  );
}
