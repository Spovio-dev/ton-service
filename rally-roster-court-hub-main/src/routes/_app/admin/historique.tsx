import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowUpRight, CalendarDays, History, Search } from "lucide-react";
import { z } from "zod";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/spovio/PageHeader";
import { EmptyState } from "@/components/spovio/EmptyState";
import { StatusBadge } from "@/components/spovio/StatusBadge";
import { UserAvatar } from "@/components/spovio/UserAvatar";
import { api, apiMessage, type AdminHistory } from "@/lib/api";
import { useDemo } from "@/lib/demo/store";
import { formatBytes, formatDate } from "@/lib/spovio";

export const Route = createFileRoute("/_app/admin/historique")({
  validateSearch: z.object({ joueur: z.string().optional() }),
  head: () => ({
    meta: [
      { title: "Historique des joueurs — Spovio" },
      { name: "description", content: "Historique des séances et des analyses par joueur." },
    ],
  }),
  component: HistoriquePage,
});

function HistoriquePage() {
  const { joueur } = Route.useSearch();
  const navigate = useNavigate();
  const { state } = useDemo();
  const [selected, setSelected] = useState(joueur ?? "");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<AdminHistory | null>(null);
  const [error, setError] = useState<string | null>(null);

  const joueurs = state.accounts.filter((a) => a.role === "player");

  useEffect(() => {
    if (!selected && joueurs[0]) setSelected(joueurs[0].id);
  }, [selected, joueurs]);

  useEffect(() => {
    if (!selected) return;
    let actif = true;
    void api
      .adminHistory(selected)
      .then((h) => {
        if (actif) {
          setData(h);
          setError(null);
        }
      })
      .catch((err) => {
        if (actif) setError(apiMessage(err));
      });
    void navigate({ to: "/admin/historique", search: { joueur: selected }, replace: true });
    return () => {
      actif = false;
    };
  }, [selected, navigate]);

  const filtered = joueurs.filter(
    (a) =>
      !search ||
      a.fullName.toLowerCase().includes(search.toLowerCase()) ||
      a.email.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Administration" title="Historique des joueurs">
        Séances, notifications et activité de chaque joueur, telles qu'enregistrées dans le backend.
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <section className="panel space-y-3 p-4">
          <div className="relative">
            <Search
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              className="pl-9"
              placeholder="Rechercher un joueur"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Rechercher un joueur"
            />
          </div>
          <ul className="max-h-[520px] space-y-1 overflow-y-auto">
            {filtered.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => setSelected(a.id)}
                  aria-pressed={selected === a.id}
                  className={`flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition-colors ${selected === a.id ? "bg-court text-court-foreground" : "hover:bg-surface"}`}
                >
                  <UserAvatar
                    name={a.fullName}
                    size="sm"
                    className={selected === a.id ? "[&>span]:ring-court" : ""}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{a.fullName}</span>
                    <span
                      className={`block truncate text-xs ${selected === a.id ? "text-court-muted" : "text-muted-foreground"}`}
                    >
                      {a.email}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-4">
          {error ? (
            <p role="alert" className="panel bg-danger-soft px-4 py-3 text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {!data && !error ? (
            <div className="h-48 animate-pulse rounded-3xl bg-card" aria-busy="true" />
          ) : null}

          {data ? (
            <>
              <section className="panel p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <UserAvatar name={data.user.fullName} size="lg" />
                    <div>
                      <h2 className="font-display text-2xl">{data.user.fullName}</h2>
                      <p className="text-sm text-muted-foreground">
                        {data.user.heightCm ? `${data.user.heightCm} cm` : "Taille non renseignée"}{" "}
                        · {data.user.club ?? "Sans club"} · {data.user.level}
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-surface px-3 py-1 text-xs tabular">
                    {data.sessions.length} séance(s)
                  </span>
                </div>
              </section>

              <section className="panel p-6">
                <h3 className="flex items-center gap-2 font-display text-xl">
                  <CalendarDays className="size-5 text-court" aria-hidden="true" /> Timeline des
                  séances
                </h3>
                {data.sessions.length ? (
                  <ol className="mt-4 space-y-3 border-l-2 border-court-line pl-5">
                    {data.sessions.map((s) => (
                      <li key={s.id} className="relative">
                        <span className="absolute top-3 -left-[27px] size-3 rounded-full bg-court ring-4 ring-card" />
                        <div className="rounded-2xl bg-surface p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-medium">{s.nom}</p>
                            <span className="text-xs text-muted-foreground">
                              {formatDate(s.date, true)}
                            </span>
                          </div>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <StatusBadge
                              status={
                                s.etat === "terminé"
                                  ? "terminee"
                                  : s.etat === "en cours"
                                    ? "en_analyse"
                                    : "erreur"
                              }
                            />
                            {s.taille_cm ? (
                              <span className="rounded-full bg-card px-2 py-1 text-xs">
                                {s.taille_cm} cm
                              </span>
                            ) : null}
                            {s.poids ? (
                              <span className="rounded-full bg-card px-2 py-1 text-xs tabular">
                                {formatBytes(s.poids)}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-3 flex flex-wrap gap-2">
                            {s.vues.map((v) => (
                              <Link
                                key={v.id}
                                to="/analyses/$id"
                                params={{ id: `${s.id}:${v.id}` }}
                                className="inline-flex items-center gap-1 rounded-full bg-court px-3 py-1 text-xs text-court-foreground hover:bg-court-deep"
                              >
                                {v.label} <ArrowUpRight className="size-3" />
                              </Link>
                            ))}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <EmptyState icon={History} title="Aucune séance">
                    Ce joueur n'a pas encore envoyé de vidéo.
                  </EmptyState>
                )}
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
