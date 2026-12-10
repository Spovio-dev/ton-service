import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarClock,
  Check,
  Lightbulb,
  PlusCircle,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { VideoCard } from "@/components/spovio/VideoCard";
import { WeekCalendar } from "@/components/spovio/WeekCalendar";
import { NotificationItem } from "@/components/spovio/NotificationList";
import { EmptyState } from "@/components/spovio/EmptyState";
import { useDemo, useMe } from "@/lib/demo/store";
import { useEstMonAnalyse } from "@/lib/demo/hooks";
import { api } from "@/lib/api";
import { ETAPES, formatDuration } from "@/lib/spovio";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/tableau-de-bord")({
  head: () => ({
    meta: [
      { title: "Tableau de bord — Spovio" },
      {
        name: "description",
        content:
          "Tes scores, tes dernières vidéos de service, tes notifications et ton calendrier.",
      },
      { property: "og:title", content: "Tableau de bord — Spovio" },
      {
        property: "og:description",
        content: "Tes scores, tes vidéos de service et les conseils de ton entraîneur.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

type NotifTab = "toutes" | "resultat" | "commentaire";

function Dashboard() {
  const me = useMe();
  const { state, refresh } = useDemo();
  const estMonAnalyse = useEstMonAnalyse();
  const [period, setPeriod] = useState<"semaine" | "mois">("mois");
  const [tab, setTab] = useState<NotifTab>("toutes");
  const [tipHidden, setTipHidden] = useState(false);

  const mine = useMemo(
    () =>
      state.analyses.filter(estMonAnalyse).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [state.analyses, estMonAnalyse],
  );
  const done = mine.filter((a) => a.status === "terminee");
  const pending = mine.filter((a) => a.status === "en_attente" || a.status === "en_analyse");
  const lastScored = done
    .filter((a) => a.score != null)
    .slice(0, 6)
    .reverse();
  const best = done.reduce<number | null>(
    (m, a) => (a.score != null && (m == null || a.score > m) ? a.score : m),
    null,
  );
  const first = lastScored[0]?.score ?? null;
  const last = lastScored.at(-1)?.score ?? null;
  const progress = first && last ? Math.round(((last - first) / first) * 100) : null;

  const periodMs = (period === "semaine" ? 7 : 30) * 86_400_000;
  const inPeriod = mine.filter((a) => Date.now() - new Date(a.createdAt).getTime() <= periodMs);
  const periodDone = inPeriod.filter((a) => a.status === "terminee");
  const avg = periodDone.length
    ? Math.round(periodDone.reduce((s, a) => s + (a.score ?? 0), 0) / periodDone.length)
    : null;

  const totalSeconds = mine.reduce((s, a) => s + a.durationS, 0);
  const secByStatus = {
    terminee: done.reduce((s, a) => s + a.durationS, 0),
    attente: pending.reduce((s, a) => s + a.durationS, 0),
    autre: mine.filter((a) => a.status === "erreur").reduce((s, a) => s + a.durationS, 0),
  };
  const pct = (v: number) => (totalSeconds ? Math.round((v / totalSeconds) * 100) : 0);

  // Weakest stage across finished analyses
  const stageAvg = ETAPES.map((e, i) => {
    const vals = done.map((a) => a.etapes[i]?.score).filter((v): v is number => v != null);
    return {
      ...e,
      avg: vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null,
    };
  });
  const weakest = stageAvg
    .filter((s) => s.avg != null)
    .sort((a, b) => (a.avg ?? 0) - (b.avg ?? 0))[0];

  const notifs = state.notifications
    .filter((n) => n.userId === me.id && (tab === "toutes" || n.kind === tab))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 4);
  const unread = state.notifications.filter((n) => n.userId === me.id && !n.read).length;
  const latestTip = done.find((a) => a.coachNotes);

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="grid min-w-0 gap-5">
        {/* Hero */}
          <section className="panel-court flex flex-col gap-6 p-5 sm:p-7 md:flex-row md:items-center md:justify-between md:p-8">
            <div className="max-w-xl space-y-3">
                <h1 className="font-display text-2xl leading-tight sm:text-3xl md:text-[2.6rem]">
                  Ton service, toujours <span className="accent-serif text-ball">plus juste</span>
                </h1>
                <p className="text-sm text-court-muted">
                  Bonjour {me.fullName.split(" ")[0]}. Envoie une nouvelle vidéo : ton entraîneur note
                  les 8 étapes et te laisse un conseil.
                </p>
            </div>
            <div className="flex items-start md:items-end">
              <Button asChild variant="clay">
                <Link to="/analyses/nouvelle">
                  <PlusCircle /> Nouvelle analyse
                </Link>
              </Button>
            </div>
          </section>

          {/* Row: time, progression */}
          <div className="grid gap-5 md:grid-cols-[1fr_0.75fr]">
            <section className="panel flex flex-col p-5">
              <div className="flex items-center justify-between text-sm text-muted-foreground">
                Vidéo analysée
                <Link
                  to="/analyses"
                  aria-label="Voir mes analyses"
                  className="rounded-full p-1 hover:bg-muted"
                >
                  <ArrowRight className="size-4" />
                </Link>
              </div>
              <p className="mt-2 font-display text-5xl tabular">{formatDuration(totalSeconds)}</p>
              <div className="mt-auto space-y-2 pt-6">
                <div className="flex gap-1.5">
                  <span
                    className="h-3 rounded-full bg-court"
                    style={{ flexGrow: Math.max(1, pct(secByStatus.terminee)) }}
                  />
                  <span
                    className="h-3 rounded-full bg-mint"
                    style={{ flexGrow: Math.max(1, pct(secByStatus.attente)) }}
                  />
                  <span
                    className="h-3 rounded-full bg-clay"
                    style={{ flexGrow: Math.max(1, pct(secByStatus.autre)) }}
                  />
                </div>
                  <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-[11px] text-muted-foreground tabular">
                    <span>
                      <span className="text-court">●</span> {pct(secByStatus.terminee)} % analysé
                    </span>
                    <span>
                      <span className="text-mint">●</span> {pct(secByStatus.attente)} % en cours
                    </span>
                    <span>
                      <span className="text-clay">●</span> {pct(secByStatus.autre)} %
                    </span>
                  </div>
                </div>
            </section>

            <section className="panel flex flex-col p-5">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm">Progression</h2>
                <span className="text-[11px] text-muted-foreground">score</span>
              </div>
              {progress != null ? (
                <span
                  className={cn(
                    "mt-1 w-fit rounded-full px-2 py-0.5 text-[11px] font-semibold tabular",
                    progress >= 0 ? "bg-court text-court-foreground" : "bg-clay text-clay-foreground",
                  )}
                >
                  {progress >= 0 ? "+" : ""}
                  {progress} %
                </span>
              ) : null}
              <div
                className="mt-3 flex min-h-24 flex-1 items-end justify-center gap-2"
                role="img"
                aria-label={`Derniers scores : ${lastScored.map((a) => a.score).join(", ") || "aucun"}`}
              >
                {lastScored.length ? (
                  lastScored.map((a, i) => (
                    <span
                      key={a.id}
                      className={cn(
                        "w-5 rounded-full",
                        i === lastScored.length - 1 ? "bg-meter" : "bg-clay-soft",
                      )}
                      style={{ height: `${Math.max(18, a.score ?? 0)}%` }}
                    />
                  ))
                ) : (
                  <p className="text-center text-xs text-muted-foreground">Pas encore de score</p>
                )}
              </div>
            </section>
          </div>

          {/* Row: stats + side cards */}
          <div className="grid gap-5 md:grid-cols-[1.35fr_1fr]">
                <section className="panel p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-xl">Statistiques</h2>
                    <div
                      role="tablist"
                      aria-label="Période"
                      className="flex rounded-full bg-muted p-1 text-xs"
                    >
                      {(["semaine", "mois"] as const).map((p) => (
                        <button
                          key={p}
                          role="tab"
                          aria-selected={period === p}
                          onClick={() => setPeriod(p)}
                          className={cn(
                            "h-8 rounded-full px-3 capitalize transition-colors",
                            period === p
                              ? "bg-court text-court-foreground"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {p === "semaine" ? "7 jours" : "30 jours"}
                        </button>
                      ))}
                    </div>
                  </div>
                      <div className="mt-4 flex flex-wrap items-end gap-x-3 gap-y-1">
                        <p className="font-display text-4xl sm:text-6xl tabular">{avg ?? "—"}</p>
                        <span className="mb-2 h-8 w-px bg-border sm:mb-3 sm:h-10" />
                        <p className="font-display text-4xl text-muted-foreground sm:text-6xl tabular">
                          {best ?? "—"}
                        </p>
                        <p className="mb-1 text-xs text-muted-foreground sm:mb-2">
                          score moyen
                          <br />
                          meilleur score
                        </p>
                      </div>
                      <div
                        className="mt-4 flex gap-[3px]"
                        role="img"
                        aria-label={`Score moyen ${avg ?? 0} sur 100`}
                      >
                        {Array.from({ length: 40 }).map((_, i) => (
                          <span
                            key={i}
                            className={cn(
                              "h-4 flex-1 rounded-full",
                              avg != null && i < Math.round((avg / 100) * 40) ? "bg-court" : "bg-muted",
                            )}
                          />
                        ))}
                      </div>
                        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div className="rounded-3xl bg-surface p-5 text-center">
                            <Check className="mx-auto size-8 text-court" aria-hidden="true" />
                            <p className="mt-3 font-display text-3xl tabular">{periodDone.length}</p>
                            <p className="text-xs text-muted-foreground">Analyses terminées</p>
                          </div>
                          <div className="rounded-3xl bg-surface p-5 text-center">
                            <CalendarClock className="mx-auto size-8 text-clay" aria-hidden="true" />
                            <p className="mt-3 font-display text-3xl tabular">
                              {inPeriod.filter((a) => a.status !== "terminee").length}
                            </p>
                            <p className="text-xs text-muted-foreground">En attente du coach</p>
                          </div>
                        </div>
                      </section>

                      <div className="grid gap-5">
                        <section className="panel-court p-3">
                          <div className="flex items-center gap-3 rounded-[1.6rem] bg-card p-3 text-foreground">
                            <span className="flex size-10 items-center justify-center rounded-full bg-mint-soft text-court">
                              <CalendarClock className="size-4" aria-hidden="true" />
                            </span>
                            <div className="flex-1">
                              <p className="text-sm font-medium">Séance vidéo programmée</p>
                              <p className="text-xs text-muted-foreground">Jeudi · 18 h 00 · Court central</p>
                            </div>
                            <span className="flex size-8 items-center justify-center rounded-full border border-court text-court">
                              <ArrowUpRight className="size-4" aria-hidden="true" />
                            </span>
                          </div>
                          <div className="mx-4 h-3 rounded-b-2xl bg-card/60" />
                        </section>

                        {!tipHidden ? (
                          <section className="panel grid grid-cols-1 gap-4 p-3 sm:grid-cols-[auto_1fr]">
                            <div className="panel-peach flex w-full flex-col justify-between p-3 sm:w-28">
                              <span className="flex size-9 items-center justify-center rounded-xl bg-court text-ball">
                                <Lightbulb className="size-4" aria-hidden="true" />
                              </span>
                              <div>
                                <p className="font-display text-lg">À travailler</p>
                                {weakest ? (
                                  <p className="mt-1 flex items-center gap-1 text-[11px]">
                                    <span
                                      className="size-2 rounded-full"
                                      style={{ background: weakest.color }}
                                    />
                                    {weakest.n}. {weakest.nom} · {weakest.avg}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                            <div className="flex flex-col py-2 pr-2">
                              <div className="flex items-start justify-between gap-2">
                                <h2 className="font-display text-xl leading-tight">Le conseil du coach</h2>
                                <button
                                  onClick={() => setTipHidden(true)}
                                  aria-label="Masquer le conseil"
                                  className="rounded-full p-1 text-muted-foreground hover:bg-muted"
                                >
                                  <X className="size-4" />
                                </button>
                              </div>
                              <p className="mt-2 line-clamp-4 text-sm text-muted-foreground">
                                {latestTip?.coachNotes ??
                                  "Envoie ta première vidéo pour recevoir un conseil personnalisé."}
                              </p>
                              {latestTip ? (
                                <Button asChild variant="mint" size="sm" className="mt-auto w-fit">
                                  <Link to="/analyses/$id" params={{ id: latestTip.id }}>
                                    Voir l'analyse <ArrowRight />
                                  </Link>
                                </Button>
                              ) : null}
                            </div>
                          </section>
                        ) : null}
                      </div>
                  </div>
              </div>

              {/* Right column */}
                <div className="grid min-w-0 content-start gap-6 rounded-[2.2rem] bg-surface/60 p-4 sm:p-5 md:p-6">
                  <WeekCalendar dates={mine.map((a) => a.createdAt)} />

                  <section aria-labelledby="videos-title" className="min-w-0">
                    <div className="flex items-center justify-between">
                      <h2 id="videos-title" className="font-display text-xl">
                        Dernières vidéos
                      </h2>
                      <Link
                        to="/analyses/nouvelle"
                        aria-label="Nouvelle analyse"
                        className="rounded-full p-1.5 hover:bg-card"
                      >
                        <PlusCircle className="size-5" />
                      </Link>
                    </div>
                    {mine.length ? (
                      <div className="-mx-1 mt-3 flex snap-x gap-3 overflow-x-auto px-1 pb-2">
                        {mine.slice(0, 6).map((a) => (
                          <VideoCard key={a.id} analysis={a} className="w-44 shrink-0 snap-start" />
                        ))}
                      </div>
                    ) : (
                      <EmptyState icon={PlusCircle} title="Aucune vidéo" className="mt-3 py-8">
                        Filme ton service et envoie-le.
                      </EmptyState>
                    )}
                  </section>

                  <section aria-labelledby="notif-title" className="min-w-0">
                    <div className="flex items-center justify-between">
                      <h2 id="notif-title" className="flex items-center gap-2 font-display text-xl">
                        Notifications
                        {unread ? (
                          <span className="flex size-5 items-center justify-center rounded-full bg-clay text-[11px] font-semibold text-clay-foreground">
                            {unread}
                          </span>
                        ) : null}
                      </h2>
                      <div className="flex gap-1">
                        <Button variant="default" size="icon-sm" asChild>
                          <Link to="/notifications" aria-label="Toutes les notifications">
                            <Bell />
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Tout marquer comme lu"
                          onClick={async () => {
                            await api.markNotificationsRead();
                            await refresh();
                          }}
                        >
                          <Check />
                        </Button>
                      </div>
                    </div>
                    <div
                      role="tablist"
                      aria-label="Filtrer les notifications"
                      className="mt-3 flex gap-4 overflow-x-auto border-b text-sm"
                    >
                      {(
                        [
                          ["toutes", "Toutes"],
                          ["resultat", "Résultats"],
                          ["commentaire", "Commentaires"],
                        ] as const
                      ).map(([k, label]) => (
                        <button
                          key={k}
                          role="tab"
                          aria-selected={tab === k}
                          onClick={() => setTab(k)}
                          className={cn(
                            "-mb-px shrink-0 border-b-2 pb-2 transition-colors",
                            tab === k
                              ? "border-court text-foreground"
                              : "border-transparent text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="mt-3 grid gap-2.5">
                      {notifs.length ? (
                        notifs.map((n) => (
                          <NotificationItem
                            key={n.id}
                            n={n}
                            onRead={async (id) => {
                              await api.markNotificationsRead([id]);
                              await refresh();
                            }}
                          />
                        ))
                      ) : (
                        <p className="py-6 text-center text-sm text-muted-foreground">Rien de nouveau.</p>
                      )}
                    </div>
                  </section>
                </div>
              </div>
              );
}
