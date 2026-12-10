import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowUpRight, FolderOpen, HardDrive, Users, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/spovio/PageHeader";
import { api, apiMessage, type AdminOverview } from "@/lib/api";
import { formatBytes, timeAgo } from "@/lib/spovio";

export const Route = createFileRoute("/_app/admin/")({
  head: () => ({
    meta: [
      { title: "Vue d'ensemble admin — Spovio" },
      { name: "description", content: "Vue d'ensemble du workspace Spovio." },
    ],
  }),
  component: AdminOverviewPage,
});

function AdminOverviewPage() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api
      .adminOverview()
      .then(setData)
      .catch((err) => setError(apiMessage(err)));
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Administration" title="Vue d'ensemble">
        Comptes, séances, stockage et derniers événements du backend Spovio.
      </PageHeader>

      {error ? (
        <p role="alert" className="panel bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {!data && !error ? (
        <div className="h-40 animate-pulse rounded-3xl bg-card" aria-busy="true" />
      ) : null}

      {data ? (
        <>
          <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              icon={Users}
              label="Comptes"
              value={String(data.accounts)}
              detail={`${data.activeAccounts} actifs`}
            />
            <Kpi
              icon={Video}
              label="Séances"
              value={String(data.sessions)}
              detail="analyses envoyées"
            />
            <Kpi
              icon={HardDrive}
              label="Stockage"
              value={formatBytes(data.storage)}
              detail="fichiers du pipeline"
            />
            <Kpi
              icon={AlertTriangle}
              label="Analyses en échec"
              value={String(data.failures)}
              detail="à vérifier"
              tone={data.failures ? "danger" : "ok"}
            />
          </dl>

          <div className="grid gap-4 md:grid-cols-3">
            <Link
              to="/admin/comptes"
              className="panel flex items-center justify-between p-5 transition-colors hover:bg-surface"
            >
              <span>
                <span className="block font-display text-lg">Gérer les comptes</span>
                <span className="text-sm text-muted-foreground">Rôles, statuts, mots de passe</span>
              </span>
              <ArrowUpRight className="size-5 text-court" />
            </Link>
            <Link
              to="/admin/fichiers"
              className="panel flex items-center justify-between p-5 transition-colors hover:bg-surface"
            >
              <span>
                <span className="block font-display text-lg">Gérer les fichiers</span>
                <span className="text-sm text-muted-foreground">Vidéos, images, PDF</span>
              </span>
              <FolderOpen className="size-5 text-court" />
            </Link>
            <Link
              to="/admin/journal"
              className="panel flex items-center justify-between p-5 transition-colors hover:bg-surface"
            >
              <span>
                <span className="block font-display text-lg">Journal d'activité</span>
                <span className="text-sm text-muted-foreground">Qui a fait quoi</span>
              </span>
              <ArrowUpRight className="size-5 text-court" />
            </Link>
          </div>

          <section className="panel p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-display text-xl">Dernière activité</h2>
              <Button asChild variant="ghost" size="sm">
                <Link to="/admin/journal">Tout voir</Link>
              </Button>
            </div>
            {data.activity.length ? (
              <ol className="mt-4 divide-y">
                {data.activity.slice(0, 8).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <span>
                      <strong className="font-medium">{a.userName}</strong> ·{" "}
                      {a.action.replace(/_/g, " ")}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {timeAgo(a.createdAt)}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">Aucune activité pour le moment.</p>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  detail,
  tone,
}: {
  icon: typeof Users;
  label: string;
  value: string;
  detail: string;
  tone?: "ok" | "danger";
}) {
  return (
    <div className="panel-court p-5">
      <div className="flex items-center justify-between text-court-muted">
        <span className="text-xs tracking-wide uppercase">{label}</span>
        <Icon className="size-5" aria-hidden="true" />
      </div>
      <p className="mt-3 font-display text-3xl text-court-foreground tabular">{value}</p>
      <p className={tone === "danger" ? "mt-1 text-xs text-clay" : "mt-1 text-xs text-court-muted"}>
        {detail}
      </p>
    </div>
  );
}
