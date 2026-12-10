import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Camera,
  Download,
  FileVideo,
  Gauge,
  MessageSquareText,
  Ruler,
  Save,
  Trash2,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { StatusBadge } from "@/components/spovio/StatusBadge";
import { EmptyState } from "@/components/spovio/EmptyState";
import { UserAvatar } from "@/components/spovio/UserAvatar";
import { useDemo } from "@/lib/demo/store";
import { useEstMonAnalyse } from "@/lib/demo/hooks";
import { api, apiMessage } from "@/lib/api";
import { globalScore } from "@/lib/demo/rules";
import {
  CAMERA_LABEL,
  ETAPES,
  STATUS_LABEL,
  THUMBS,
  WORKFLOW_LABEL,
  formatBytes,
  formatDate,
  formatDuration,
  scoreTone,
} from "@/lib/spovio";
import type { Analysis, AnalysisStatus, EtapeResult, WorkflowStatus } from "@/lib/demo/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/analyses/$id")({
  head: () => ({
    meta: [
      { title: "Analyse du service — Spovio" },
      {
        name: "description",
        content:
          "Résultat du service en 8 étapes : scores, commentaires et conseil de l'entraîneur.",
      },
      { property: "og:title", content: "Analyse du service — Spovio" },
      { property: "og:description", content: "Résultat du service en 8 étapes." },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AnalysisDetail,
});

const TONE_TEXT = {
  success: "text-success",
  warning: "text-clay",
  destructive: "text-destructive",
  outline: "text-muted-foreground",
} as const;

function AnalysisDetail() {
  const { id } = Route.useParams();
  const { state, isAdmin, isCoach, refresh, videoUrls, setVideoUrl } = useDemo();
  const estMonAnalyse = useEstMonAnalyse();
  const navigate = useNavigate();
  const [live, setLive] = useState<Analysis | null>(
    () => state.analyses.find((x) => x.id === id) ?? null,
  );
  const [active, setActive] = useState(0);
  const [videoMode, setVideoMode] = useState<"annote" | "pauses">("annote");
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let actif = true;
    void api
      .getAnalysis(id)
      .then((found) => {
        if (actif && found) setLive(found);
      })
      .catch(() => undefined);
    return () => {
      actif = false;
    };
  }, [id]);

  useEffect(() => {
    if (live?.status !== "en_analyse" && live?.status !== "en_attente") return;
    const timer = window.setInterval(() => {
      void api
        .getAnalysis(id)
        .then((found) => {
          if (found) setLive(found);
        })
        .catch(() => undefined);
    }, 2500);
    return () => window.clearInterval(timer);
  }, [id, live?.status]);

  const a = live ?? state.analyses.find((x) => x.id === id) ?? null;

  if (!a || (!isAdmin && !isCoach && !estMonAnalyse(a))) {
    return (
      <EmptyState
        icon={FileVideo}
        title="Analyse introuvable"
        action={
          <Button asChild>
            <Link to="/analyses">Retour aux analyses</Link>
          </Button>
        }
      >
        Elle a peut-être été supprimée.
      </EmptyState>
    );
  }
  const owner = state.accounts.find((x) => x.id === a.userId);
  const url = videoUrls[a.id];
  const backend = a.backend;
  const resultat = backend?.resultat ?? null;
  const videoSrc =
    url ??
    (backend && resultat
      ? api.fileUrl(
          backend.sessionId,
          backend.videoId,
          videoMode === "pauses"
            ? (resultat.video_pauses?.fichier ?? "service_etapes.mp4")
            : "service_annote.mp4",
        )
      : null);

  /** Les boutons d'étape amènent la vidéo exactement sur l'image analysée. */
  const voirEtape = (index: number) => {
    setActive(index);
    const video = videoRef.current;
    if (!video || !resultat) return;
    const temps =
      videoMode === "pauses"
        ? (resultat.video_pauses?.temps?.[index] ?? null)
        : (resultat.etapes?.[index]?.temps ?? null);
    if (temps == null) return;
    video.currentTime = temps;
    void video.play().catch(() => undefined);
  };
  // `image` est un index d'image dans le pipeline ; les fichiers sont nommés etape_1..8.jpg.
  const vuesSeance = backend
    ? state.analyses.filter((x) => x.backend?.sessionId === backend.sessionId)
    : [];
  const etapeImage = resultat?.etapes?.[active] ? active + 1 : null;
  const tone = scoreTone(a.score);
  const et = ETAPES[active]!;
  const res = a.etapes[active];

  const remove = async () => {
    try {
      await api.deleteAnalysis(a.id);
      await refresh();
      setVideoUrl(a.id, null);
      toast.success("Analyse supprimée.");
      navigate({ to: "/analyses" });
    } catch (error) {
      toast.error(apiMessage(error));
    }
  };

  return (
    <div className="space-y-5">
      <nav
        aria-label="Fil d'Ariane"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <Button asChild variant="ghost" size="sm" className="-ml-3">
          <Link to="/analyses">
            <ArrowLeft /> Analyses
          </Link>
        </Button>
        <span aria-hidden="true">›</span>
        <span className="truncate text-foreground">{a.title}</span>
      </nav>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="panel overflow-hidden p-3">
          <div className="relative overflow-hidden rounded-3xl bg-court-deep">
            {videoSrc ? (
              <video
                ref={videoRef}
                key={videoSrc}
                src={videoSrc}
                controls
                preload="metadata"
                className="aspect-video w-full"
              />
            ) : (
              <>
                <img
                  src={THUMBS[a.thumb]}
                  alt={`Aperçu de la vidéo « ${a.title} »`}
                  className="aspect-video w-full object-cover"
                />
                <span className="bg-scrim absolute inset-0" />
                <span className="absolute bottom-4 left-4 rounded-full bg-court-deep/80 px-3 py-1 text-xs text-court-foreground">
                  {a.status === "en_analyse" || a.status === "en_attente"
                    ? "Vidéo en cours de traitement par le pipeline"
                    : a.videoName
                      ? "Vidéo annotée indisponible — analyse en attente"
                      : "Fichier vidéo supprimé par l'admin"}
                </span>
              </>
            )}
            <span className="absolute top-4 left-4 inline-flex items-center gap-2 rounded-full bg-court-deep/85 px-3 py-1.5 text-xs text-court-foreground">
              <span className="size-2.5 rounded-full" style={{ background: et.color }} />
              Étape {et.n}/8 — {et.nom}
            </span>
          </div>

          {/* Stage timeline */}
          <ol className="mt-3 grid grid-cols-4 gap-2 md:grid-cols-8" aria-label="Les 8 étapes">
            {ETAPES.map((e, i) => {
              const s = a.etapes[i]?.score ?? null;
              return (
                <li key={e.n}>
                  <button
                    type="button"
                    onClick={() => voirEtape(i)}
                    title="Aller à l'image analysée et afficher le score IA"
                    aria-pressed={active === i}
                    className={cn(
                      "flex w-full flex-col gap-2 rounded-2xl border-2 p-2.5 text-left transition-colors",
                      active === i
                        ? "border-court bg-surface"
                        : "border-transparent hover:bg-surface",
                    )}
                  >
                    <span className="h-1.5 rounded-full" style={{ background: e.color }} />
                    <span className="text-[11px] text-muted-foreground tabular">{e.n}</span>
                    <span className="text-xs leading-tight font-medium">{e.nom}</span>
                    <span className={cn("font-display text-lg tabular", TONE_TEXT[scoreTone(s)])}>
                      {s ?? "—"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>

          {vuesSeance.length > 1 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-surface p-3">
              <span className="text-xs text-muted-foreground">Vues de la séance :</span>
              {vuesSeance.map((vue, i) => (
                <Button
                  key={vue.id}
                  variant={vue.id === a.id ? "clay" : "outline"}
                  size="sm"
                  onClick={() => void navigate({ to: "/analyses/$id", params: { id: vue.id } })}
                  aria-current={vue.id === a.id ? "page" : undefined}
                >
                  Caméra {i + 1} · {CAMERA_LABEL[vue.cameraView]}
                </Button>
              ))}
            </div>
          ) : null}

          <div className="mt-3 rounded-3xl bg-surface p-5" aria-live="polite">
            <div className="flex items-center gap-3">
              <span
                className="flex size-9 items-center justify-center rounded-full text-sm font-semibold text-court-deep"
                style={{ background: et.color }}
              >
                {et.n}
              </span>
              <div>
                <p className="font-display text-xl">{et.nom}</p>
                <p className="text-xs text-muted-foreground">{et.aide}</p>
              </div>
            </div>
            {etapeImage != null && backend ? (
              <img
                src={api.fileUrl(backend.sessionId, backend.videoId, `etape_${etapeImage}.jpg`)}
                alt={`Image extraite pour l'étape ${et.nom}`}
                loading="lazy"
                className="mt-3 aspect-video w-full rounded-2xl bg-court-deep object-cover"
              />
            ) : null}
            <p className="mt-3 text-sm">
              {res?.comment ||
                (a.status === "terminee"
                  ? "Pas de commentaire pour cette étape."
                  : "En attente de l'analyse de l'entraîneur.")}
            </p>
          </div>
        </section>

        <div className="grid content-start gap-5">
          <section className="panel p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={a.status} />
                  {a.fiabilite != null ? (
                    <span className="rounded-full bg-surface px-2.5 py-1 text-[11px] text-muted-foreground tabular">
                      Fiabilité {a.fiabilite}/100
                    </span>
                  ) : null}
                  {a.workflowStatus ? (
                    <span className="rounded-full bg-mint-soft px-2.5 py-1 text-[11px] text-court">
                      {WORKFLOW_LABEL[a.workflowStatus]}
                    </span>
                  ) : null}
                </div>
                <h1 className="mt-3 font-display text-2xl leading-tight">{a.title}</h1>
                <p className="mt-1 text-xs text-muted-foreground">
                  Envoyée le {formatDate(a.createdAt, true)}
                </p>
              </div>
              <div className="text-right">
                <p className={cn("font-display text-5xl tabular", TONE_TEXT[tone])}>
                  {a.score ?? "—"}
                </p>
                <p className="text-xs text-muted-foreground">score IA / 100</p>
              </div>
            </div>
            <dl className="mt-5 grid grid-cols-2 gap-3 text-sm">
              {isAdmin && owner ? (
                <div className="col-span-2 flex items-center gap-3 rounded-2xl bg-surface p-3">
                  <UserAvatar name={owner.fullName} size="sm" />
                  <div className="min-w-0 flex-1">
                    <dt className="sr-only">Joueur</dt>
                    <dd className="truncate font-medium">{owner.fullName}</dd>
                    <dd className="truncate text-xs text-muted-foreground">{owner.email}</dd>
                  </div>
                  <Button asChild variant="ghost" size="sm" className="shrink-0">
                    <Link to="/admin/historique" search={{ joueur: owner.id }}>
                      <UserRound /> Historique
                    </Link>
                  </Button>
                </div>
              ) : null}
              <Meta icon={Camera} label="Vue" value={CAMERA_LABEL[a.cameraView]} />
              <Meta
                icon={Ruler}
                label="Taille"
                value={a.heightCm ? `${a.heightCm} cm` : "Non renseignée"}
              />
              <Meta
                icon={FileVideo}
                label="Fichier"
                value={a.videoName ? formatBytes(a.videoSize) : "Supprimé"}
              />
              <Meta icon={FileVideo} label="Durée" value={formatDuration(a.durationS)} />
            </dl>
            {!a.heightCm ? (
              <p className="mt-3 rounded-2xl bg-warning-soft px-3 py-2 text-xs text-clay-foreground">
                Sans taille, seuls les angles et durées sont fiables.
              </p>
            ) : null}
          </section>

          <section className="panel p-6">
            <h2 className="flex items-center gap-2 font-display text-xl">
              <MessageSquareText className="size-5 text-clay" aria-hidden="true" /> Le mot du coach
            </h2>
            <p className="mt-3 text-sm text-muted-foreground">
              {a.coachNotes ?? "Ton entraîneur n'a pas encore laissé de commentaire."}
            </p>
            {a.analysedAt ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Publié le {formatDate(a.analysedAt, true)}
              </p>
            ) : null}
          </section>

          <ResultatPipeline analyse={a} videoMode={videoMode} onVideoMode={setVideoMode} />

          {isAdmin || isCoach ? (
            <ResultEditor
              // Les scores IA arrivent après le premier rendu (appel `getAnalysis`) :
              // remonter l'éditeur quand ils changent évite d'afficher des « - ».
              key={`${a.id}:${a.status}:${a.etapes.map((e) => e.score ?? "n").join(",")}`}
              analysis={a}
              asCoach={isCoach}
              onSaved={async () => {
                const updated = await api.getAnalysis(a.id);
                if (updated) setLive(updated);
              }}
            />
          ) : null}

          {!isCoach ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" className="w-fit text-destructive hover:bg-danger-soft">
                  <Trash2 /> Supprimer cette analyse
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Supprimer « {a.title} » ?</AlertDialogTitle>
                  <AlertDialogDescription>
                    La vidéo, les scores et les commentaires seront définitivement effacés.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Annuler</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={remove}
                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  >
                    Supprimer
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Meta({ icon: Icon, label, value }: { icon: typeof Camera; label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface p-3">
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden="true" /> {label}
      </dt>
      <dd className="mt-1 font-medium">{value}</dd>
    </div>
  );
}

const STATUT_PIPELINE: Record<string, string> = {
  correct: "Conforme",
  surveiller: "À surveiller",
  erreur: "À corriger",
  na: "Non mesurable",
};

/** Affiche les mesures réelles produites par backend/pipeline.py. */
function ResultatPipeline({
  analyse,
  videoMode,
  onVideoMode,
}: {
  analyse: Analysis;
  videoMode: "annote" | "pauses";
  onVideoMode: (mode: "annote" | "pauses") => void;
}) {
  const backend = analyse.backend;
  const resultat = backend?.resultat ?? null;

  if (!backend || !resultat) {
    return (
      <section className="panel p-6">
        <h2 className="flex items-center gap-2 font-display text-xl">
          <Activity className="size-5 text-court" aria-hidden="true" /> Mesures du pipeline
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {analyse.status === "en_analyse"
            ? `Traitement en cours : ${backend?.etape ?? "lecture de la vidéo"} (${Math.round((backend?.progression ?? 0) * 100)} %).`
            : "Les mesures apparaîtront ici dès que le pipeline aura terminé l'analyse."}
        </p>
        {backend?.erreur ? <p className="mt-2 text-sm text-destructive">{backend.erreur}</p> : null}
      </section>
    );
  }

  const mesures = resultat.mesures ?? {};
  const fiable = mesures["fiable_poignet"] !== false;
  const alerte = resultat.diagnostic?.alerte;
  const chrono = resultat.calcul?.chrono_s?.["total"];
  const videos = [
    { label: "Vidéo annotée", mode: "annote" as const, name: "service_annote.mp4" },
    {
      label: "Vidéo avec arrêts",
      mode: "pauses" as const,
      name: resultat.video_pauses?.fichier ?? "service_etapes.mp4",
    },
  ];
  const fichiers = [
    { label: "Courbes", name: "courbes.png" },
    { label: "Bilan PDF", name: "bilan.pdf" },
  ];

  return (
    <section className="panel space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-xl">
          <Activity className="size-5 text-court" aria-hidden="true" /> Mesures du pipeline
        </h2>
        <span className="rounded-full bg-court px-3 py-1 text-xs text-court-foreground">
          Vue détectée : {resultat.vue_auto || "auto"}
        </span>
      </div>

      {alerte ? (
        <p
          role="alert"
          className="flex gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-clay-foreground"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {alerte}
        </p>
      ) : null}

      <dl className="grid gap-3 sm:grid-cols-3">
        <Mesure
          label="Contact / taille"
          valeur={mesures["contact_x_taille"]}
          unite="× taille"
          fiable={fiable}
        />
        <Mesure
          label="Décollage"
          valeur={mesures["saut_cm"]}
          unite="cm"
          fiable={mesures["taille_cm"] != null}
        />
        <Mesure
          label="Vitesse poignet max"
          valeur={mesures["vitesse_poignet_max_ms"]}
          unite="m/s"
          fiable={fiable}
        />
      </dl>

      {chrono != null ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Gauge className="size-4" aria-hidden="true" /> Temps de calcul : {chrono} s ·{" "}
          {resultat.images ?? 0} images analysées
        </p>
      ) : null}

      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Analyse IA automatique : 8 étapes, angles, tuiles de fiabilité, commentaires et scores
          /100 générés par le pipeline. Le coach n'ajoute que ses remarques.
        </p>
        {(resultat.etapes ?? []).map((etape, i) => {
          const jugements = etape.commentaires.filter((c) => c.statut !== "na");
          const mauvais = jugements.some((c) => c.statut === "erreur");
          const douteux = jugements.some((c) => c.statut === "surveiller");
          const couleur = ETAPES[i]?.color ?? "var(--court)";
          return (
            <details key={etape.numero} className="group rounded-2xl bg-surface p-3">
              <summary className="flex cursor-pointer list-none items-center gap-2">
                <span className="size-2.5 rounded-full" style={{ background: couleur }} />
                <span className="flex-1 text-sm font-medium">
                  {ETAPES[i]?.nom ?? etape.nom}
                  <span className="ml-2 text-[11px] font-normal text-muted-foreground">
                    {etape.nom} · {etape.duree?.toFixed(2)} s
                  </span>
                </span>
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[11px]",
                    mauvais
                      ? "bg-danger-soft text-destructive"
                      : douteux
                        ? "bg-warning-soft text-clay-foreground"
                        : "bg-mint-soft text-court",
                  )}
                >
                  {mauvais ? "À corriger" : douteux ? "À surveiller" : "Conforme / NA"}
                </span>
              </summary>
              <div className="mt-3 space-y-3 border-t pt-3">
                {etape.commentaires?.length ? (
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      Commentaires IA
                    </p>
                    <ul className="mt-1 space-y-1">
                      {etape.commentaires.map((c, j) => (
                        <li key={j} className="text-xs text-muted-foreground">
                          <span
                            className={cn(
                              "mr-1 font-medium",
                              c.statut === "erreur"
                                ? "text-destructive"
                                : c.statut === "surveiller"
                                  ? "text-clay-foreground"
                                  : c.statut === "correct"
                                    ? "text-court"
                                    : "text-muted-foreground",
                            )}
                          >
                            {STATUT_PIPELINE[c.statut] ?? c.statut}:
                          </span>
                          {c.titre}
                          {c.detail ? ` — ${c.detail}` : ""}
                          {c.fiable === false ? " (peu fiable)" : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {etape.tuiles?.length ? (
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      Tuiles / fiabilité
                    </p>
                    <div className="mt-1 grid gap-1 sm:grid-cols-2">
                      {etape.tuiles.map((t) => (
                        <div
                          key={t.cle}
                          className="flex items-center justify-between gap-2 rounded-xl bg-background/70 px-2 py-1 text-[11px]"
                        >
                          <span className="min-w-0 truncate text-muted-foreground">{t.label}</span>
                          <span className="shrink-0 tabular">
                            <span
                              className={
                                t.fiable ? "text-foreground" : "text-muted-foreground line-through"
                              }
                            >
                              {t.valeur}
                            </span>
                            {t.ref ? (
                              <span className="text-muted-foreground">
                                {" "}
                                / {t.ref[0]}-{t.ref[1]}
                              </span>
                            ) : null}
                            <span
                              className={cn(
                                "ml-1",
                                t.statut === "ok"
                                  ? "text-court"
                                  : t.statut === "attention"
                                    ? "text-clay-foreground"
                                    : t.statut === "erreur"
                                      ? "text-destructive"
                                      : "text-muted-foreground",
                              )}
                            >
                              {t.statut}
                            </span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {etape.angles && Object.keys(etape.angles).length ? (
                  <div>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      Angles détectés
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {Object.entries(etape.angles)
                        .map(([k, v]) => `${k}: ${v}°`)
                        .join(" · ")}
                    </p>
                  </div>
                ) : null}
              </div>
            </details>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2 border-t pt-4">
        {videos.map((v) => (
          <Button
            key={v.mode}
            variant={videoMode === v.mode ? "clay" : "outline"}
            size="sm"
            onClick={() => onVideoMode(v.mode)}
          >
            <FileVideo /> {v.label}
          </Button>
        ))}
        {fichiers.map((f) => (
          <Button key={f.name} asChild variant="outline" size="sm">
            <a
              href={api.fileUrl(backend.sessionId, backend.videoId, f.name, true)}
              target="_blank"
              rel="noreferrer"
            >
              <Download /> {f.label}
            </a>
          </Button>
        ))}
      </div>
    </section>
  );
}

function Mesure({
  label,
  valeur,
  unite,
  fiable,
}: {
  label: string;
  valeur: number | boolean | undefined;
  unite: string;
  fiable: boolean;
}) {
  return (
    <div className="rounded-2xl bg-surface p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 flex items-baseline gap-1">
        <span
          className={cn(
            "font-display text-2xl tabular",
            fiable ? "text-foreground" : "text-muted-foreground line-through",
          )}
        >
          {typeof valeur === "number" ? valeur : "—"}
        </span>
        <span className="text-xs text-muted-foreground">{unite}</span>
      </dd>
      <dd className={cn("mt-1 text-[11px]", fiable ? "text-success" : "text-destructive")}>
        {fiable ? "Mesure fiable" : "Mesure à écarter"}
      </dd>
    </div>
  );
}

function ResultEditor({
  analysis,
  asCoach = false,
  onSaved,
}: {
  analysis: Analysis;
  asCoach?: boolean;
  onSaved: () => void | Promise<void>;
}) {
  const a = analysis;
  const { refresh } = useDemo();
  const [status, setStatus] = useState<AnalysisStatus>(
    a.status === "en_attente" ? "en_analyse" : a.status,
  );
  const [statut, setStatut] = useState<WorkflowStatus>(a.workflowStatus ?? "brouillon");
  const [etapes, setEtapes] = useState<EtapeResult[]>(a.etapes);
  const [notes, setNotes] = useState(a.coachNotes ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setError(null);
  }, [status, statut, etapes, notes]);

  const setStep = (i: number, patch: Partial<EtapeResult>) =>
    setEtapes((prev) => prev.map((e, j) => (j === i ? { ...e, ...patch } : e)));

  const save = async (nextStatus = status, nextStatut = statut) => {
    setBusy(true);
    setError(null);
    try {
      await api.saveResult(
        a.id,
        {
          status: nextStatus,
          statut: nextStatut,
          // Les scores sont recalculés par l'IA depuis resultat.json : le coach
          // ne transmet que ses remarques, même si l'état local porte les scores IA.
          etapes: etapes.map((e) => ({ ...e, score: null })),
          coachNotes: notes,
        },
        asCoach,
      );
      setStatus(nextStatus);
      setStatut(nextStatut);
      await refresh();
      await onSaved();
      toast.success(
        nextStatut === "terminee" || nextStatut === "validee"
          ? "Résultat publié, le joueur est notifié."
          : "Analyse enregistrée.",
      );
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const preview = globalScore(etapes);

  return (
    <section
      className="panel space-y-4 border-2 border-court/20 p-6"
      aria-labelledby="editor-title"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="editor-title" className="font-display text-xl">
          Remarques du coach
        </h2>
        <span className="rounded-full bg-court px-3 py-1 text-xs text-court-foreground tabular">
          Score IA : {preview ?? "-"} / 100
        </span>
      </div>
      <div className="space-y-2">
        <Label htmlFor="status">Statut</Label>
        <Select value={status} onValueChange={(v) => setStatus(v as AnalysisStatus)}>
          <SelectTrigger id="status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(STATUS_LABEL) as AnalysisStatus[]).map((k) => (
              <SelectItem key={k} value={k}>
                {STATUS_LABEL[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="workflow-statut">Statut de travail</Label>
        <Select value={statut} onValueChange={(v) => setStatut(v as WorkflowStatus)}>
          <SelectTrigger id="workflow-statut">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(WORKFLOW_LABEL) as WorkflowStatus[]).map((k) => (
              <SelectItem key={k} value={k}>
                {WORKFLOW_LABEL[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <ol className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
        {ETAPES.map((e, i) => {
          const r = etapes[i]!;
          return (
            <li key={e.n} className="rounded-2xl bg-surface p-3">
              <div className="flex items-center gap-2">
                <span className="size-2.5 rounded-full" style={{ background: e.color }} />
                <span className="flex-1 text-sm font-medium">
                  {e.n}. {e.nom}
                </span>
                <span
                  className="rounded-full bg-mint-soft px-2 py-0.5 text-xs text-court tabular"
                  title="Score calculé par le pipeline à partir de ses propres jugements"
                >
                  IA {r.score ?? "-"}
                </span>
              </div>
              <Input
                className="mt-3 h-9"
                value={r.comment}
                onChange={(ev) => setStep(i, { comment: ev.target.value })}
                placeholder="Ta remarque pour cette étape"
                aria-label={`Remarque ${e.nom}`}
                maxLength={200}
              />
            </li>
          );
        })}
      </ol>
      <div className="space-y-2">
        <Label htmlFor="notes">Conseil global au joueur</Label>
        <Textarea
          id="notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={600}
          placeholder="Ce qu'il doit travailler en priorité…"
        />
      </div>
      {error ? (
        <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button variant="clay" onClick={() => save("terminee", "terminee")} disabled={busy}>
          Publier le résultat
        </Button>
        <Button variant="outline" onClick={() => save()} disabled={busy}>
          <Save /> Enregistrer
        </Button>
      </div>
    </section>
  );
}
