import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Clock3,
  ExternalLink,
  GitCompare,
  Info,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/spovio/PageHeader";
import { EmptyState } from "@/components/spovio/EmptyState";
import { useDemo } from "@/lib/demo/store";
import { api, apiMessage, type ComparaisonVideo } from "@/lib/api";
import type { Analysis, RosterPlayer } from "@/lib/demo/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/coach/comparer")({
  head: () => ({
    meta: [
      { title: "Comparer — Spovio" },
      {
        name: "description",
        content:
          "Compare deux analyses de l'historique d'un même joueur, filmées sous deux angles.",
      },
    ],
  }),
  component: Comparer,
});

type Comparaison = ComparaisonVideo & {
  verdict?: string;
  raison?: string;
  correlation?: number;
  decalage_s?: number;
  services_a?: number;
  services_b?: number;
  duree_a?: number;
  duree_b?: number;
  instants_a?: number[];
  instants_b?: number[];
  ecarts_a?: unknown[];
  ecarts_b?: unknown[];
  alerte_a?: string | null;
  alerte_b?: string | null;
  probleme_a?: string | null;
  probleme_b?: string | null;
  son?: { verdict?: string; pic?: number } | null;
  analyse_a?: string;
  analyse_b?: string;
};

const VERDICT_LABEL: Record<string, string> = {
  meme: "Même séquence, deux caméras",
  different: "Séquences différentes",
  doute: "À vérifier à l'œil",
  indecidable: "Indécidable",
};

const VERDICT_STYLE: Record<string, string> = {
  meme: "bg-mint-soft text-court",
  different: "bg-danger-soft text-destructive",
  doute: "bg-warning-soft text-warning",
  indecidable: "bg-muted text-muted-foreground",
};

function nombre(value: number | undefined, suffixe = ""): string {
  return typeof value === "number" ? `${value}${suffixe}` : "—";
}

function instants(values: number[] | undefined): string {
  if (!values?.length) return "Aucun service repéré";
  return values.map((v) => `${Number(v).toFixed(1)} s`).join(" · ");
}

function ecarts(values: unknown[] | undefined): string {
  return values?.length ? `${values.length} écart(s)` : "Aucun écart";
}

/**
 * Une séance importée par le coach porte directement `player_id`, tandis qu'une
 * séance envoyée par le joueur porte son `user_id` : on ramène les deux au même
 * identifiant de fiche joueur pour retrouver son historique complet.
 */
function cleJoueur(a: Analysis, roster: RosterPlayer[]): string {
  return a.playerId ?? roster.find((p) => p.userId === a.userId)?.id ?? a.userId;
}

function Mesure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-display text-lg tabular">{value}</dd>
    </div>
  );
}

function Comparer() {
  const { state, roster } = useDemo();
  const [playerId, setPlayerId] = useState("");
  const [aId, setAId] = useState("");
  const [bId, setBId] = useState("");
  const [resultat, setResultat] = useState<Comparaison | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parJoueur = useMemo(() => {
    const carte = new Map<string, Analysis[]>();
    for (const a of state.analyses) {
      const cle = cleJoueur(a, roster);
      const liste = carte.get(cle) ?? [];
      liste.push(a);
      carte.set(cle, liste);
    }
    return carte;
  }, [state.analyses, roster]);

  const joueurs = useMemo(
    () =>
      [...parJoueur.entries()]
        .map(([cle, analyses]) => ({
          cle,
          analyses,
          nom:
            roster.find((p) => p.id === cle)?.fullName ??
            state.accounts.find((a) => a.id === cle)?.fullName ??
            cle,
        }))
        .sort((x, y) => x.nom.localeCompare(y.nom)),
    [parJoueur, roster, state.accounts],
  );

  const analyses = playerId ? (parJoueur.get(playerId) ?? []) : [];
  const titre = (id: string) => analyses.find((a) => a.id === id)?.title ?? id;

  const submit = async () => {
    if (!aId || !bId) {
      setError("Choisis deux analyses du même joueur.");
      return;
    }
    setBusy(true);
    setError(null);
    setResultat(null);
    try {
      setResultat(await api.comparerAnalyses(aId, bId));
      toast.success("Comparaison terminée.");
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const idA = resultat?.analyse_a ?? aId;
  const idB = resultat?.analyse_b ?? bId;
  const verdict = resultat?.verdict ?? "";

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Espace coach" title="Comparer">
        Sélectionne deux analyses déjà présentes dans l'historique d'un même joueur : le pipeline
        vérifie si elles montrent la même série filmée sous deux angles.
      </PageHeader>

      {error ? (
        <p role="alert" className="panel bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <section className="panel grid gap-4 p-5 md:grid-cols-3">
        <div className="space-y-2">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="cmp-joueur">
            Joueur
          </label>
          <Select
            value={playerId}
            onValueChange={(v) => {
              setPlayerId(v);
              setAId("");
              setBId("");
              setResultat(null);
              setError(null);
            }}
          >
            <SelectTrigger id="cmp-joueur">
              <SelectValue placeholder="Choisir un joueur" />
            </SelectTrigger>
            <SelectContent>
              {joueurs.map((j) => (
                <SelectItem key={j.cle} value={j.cle}>
                  {j.nom} ({j.analyses.length})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {(["a", "b"] as const).map((cle) => {
          const value = cle === "a" ? aId : bId;
          const setter = cle === "a" ? setAId : setBId;
          return (
            <div key={cle} className="space-y-2">
              <label className="text-xs font-medium text-muted-foreground" htmlFor={`cmp-${cle}`}>
                Analyse {cle === "a" ? "A" : "B"}
              </label>
              <Select
                value={value}
                onValueChange={(v) => {
                  setter(v);
                  setResultat(null);
                }}
              >
                <SelectTrigger id={`cmp-${cle}`} disabled={!playerId || analyses.length < 2}>
                  <SelectValue
                    placeholder={!playerId ? "Choisir d'abord un joueur" : "Choisir une analyse"}
                  />
                </SelectTrigger>
                <SelectContent>
                  {analyses.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          );
        })}

        <div className="flex items-end md:col-span-3">
          <Button variant="clay" disabled={busy || !aId || !bId || aId === bId} onClick={submit}>
            <GitCompare /> {busy ? "Comparaison…" : "Comparer les deux analyses"}
          </Button>
        </div>
      </section>

      {resultat ? (
        <section className="panel space-y-5 p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2 font-display text-xl">
                <GitCompare className="size-5 text-clay" aria-hidden="true" /> Résultat de la
                comparaison
              </h2>
              <p className="text-xs text-muted-foreground">
                Deux analyses du même joueur, comparées par le pipeline.
              </p>
            </div>
            <span
              className={cn(
                "shrink-0 rounded-full px-3 py-1 text-xs font-medium",
                VERDICT_STYLE[verdict] ?? "bg-muted text-muted-foreground",
              )}
            >
              {(VERDICT_LABEL[verdict] ?? verdict) || "Résultat"}
            </span>
          </div>

          <div className="flex gap-3 rounded-2xl bg-surface p-4 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-clay" aria-hidden="true" />
            <p className="text-muted-foreground">{resultat.raison}</p>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {(["a", "b"] as const).map((cle) => {
              const id = cle === "a" ? idA : idB;
              const services = cle === "a" ? resultat.services_a : resultat.services_b;
              const liste = cle === "a" ? resultat.instants_a : resultat.instants_b;
              const ecart = cle === "a" ? resultat.ecarts_a : resultat.ecarts_b;
              const duree = cle === "a" ? resultat.duree_a : resultat.duree_b;
              const probleme = cle === "a" ? resultat.probleme_a : resultat.probleme_b;
              return (
                <div key={cle} className="rounded-2xl border border-border/60 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-muted-foreground">
                        Analyse {cle.toUpperCase()}
                      </p>
                      <p className="mt-1 truncate font-medium" title={titre(id)}>
                        {titre(id)}
                      </p>
                    </div>
                    <Button asChild variant="outline" size="sm" className="shrink-0">
                      <Link to="/analyses/$id" params={{ id }}>
                        Ouvrir <ExternalLink aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Services</dt>
                      <dd className="mt-0.5 font-medium tabular">{nombre(services)} service(s)</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Durée</dt>
                      <dd className="mt-0.5 font-medium tabular">{nombre(duree, " s")}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="flex items-center gap-1 text-muted-foreground">
                        <Clock3 className="size-3" aria-hidden="true" /> Instants repérés
                      </dt>
                      <dd className="mt-0.5 font-medium tabular">{instants(liste)}</dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="flex items-center gap-1 text-muted-foreground">
                        <Activity className="size-3" aria-hidden="true" /> Écarts
                      </dt>
                      <dd className="mt-0.5 font-medium">{ecarts(ecart)}</dd>
                    </div>
                  </dl>
                  {probleme ? (
                    <p className="mt-3 flex gap-2 rounded-xl bg-danger-soft px-3 py-2 text-xs text-destructive">
                      <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
                      {probleme}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>

          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Mesure label="Décalage" value={nombre(resultat.decalage_s, " s")} />
            <Mesure
              label="Corrélation"
              value={
                typeof resultat.correlation === "number" ? resultat.correlation.toFixed(3) : "—"
              }
            />
            <Mesure
              label="Durée A / B"
              value={`${nombre(resultat.duree_a)} / ${nombre(resultat.duree_b)} s`}
            />
            <Mesure
              label="Son"
              value={
                resultat.son
                  ? `${resultat.son.verdict ?? "—"}${typeof resultat.son.pic === "number" ? ` · ${resultat.son.pic}` : ""}`
                  : "Non exploité"
              }
            />
            <Mesure label="Verdict moteur" value={verdict || "—"} />
          </dl>

          {resultat.alerte_a || resultat.alerte_b ? (
            <div className="grid gap-3 md:grid-cols-2">
              {(["a", "b"] as const).map((cle) => {
                const alerte = cle === "a" ? resultat.alerte_a : resultat.alerte_b;
                if (!alerte) return null;
                return (
                  <p
                    key={cle}
                    className="flex gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-xs text-warning"
                  >
                    <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
                    <span>
                      <span className="font-medium">Analyse {cle.toUpperCase()} :</span> {alerte}
                    </span>
                  </p>
                );
              })}
            </div>
          ) : null}

          {resultat.son?.verdict ? (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Volume2 className="size-4" aria-hidden="true" /> Son : {resultat.son.verdict}
            </p>
          ) : null}

          <details className="rounded-2xl bg-surface p-3">
            <summary className="cursor-pointer text-xs text-muted-foreground">
              Données brutes du pipeline (diagnostic)
            </summary>
            <pre className="mt-2 max-h-80 overflow-auto text-[11px]">
              {JSON.stringify(resultat, null, 2)}
            </pre>
          </details>
        </section>
      ) : (
        <EmptyState icon={GitCompare} title="Aucune comparaison">
          Choisis un joueur puis deux analyses de son historique pour lancer la vérification.
        </EmptyState>
      )}
    </div>
  );
}
