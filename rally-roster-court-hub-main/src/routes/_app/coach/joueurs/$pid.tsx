import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowLeft, CalendarClock, FileVideo, Pencil, Plus, UploadCloud } from "lucide-react";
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
import { PageHeader } from "@/components/spovio/PageHeader";
import { EmptyState } from "@/components/spovio/EmptyState";
import { VideoCard } from "@/components/spovio/VideoCard";
import { UserAvatar } from "@/components/spovio/UserAvatar";
import { CoachStat, FiabiliteBadge, StatutTravail } from "@/components/spovio/coach";
import { useDemo } from "@/lib/demo/store";
import { api, apiMessage } from "@/lib/api";
import { formatDate, LEVEL_LABEL } from "@/lib/spovio";
import type { Level, RosterPlayer, SessionResume, WorkflowStatus } from "@/lib/demo/types";

export const Route = createFileRoute("/_app/coach/joueurs/$pid")({
  head: () => ({
    meta: [{ title: "Profil joueur — Spovio" }],
  }),
  component: ProfilJoueur,
});

function ProfilJoueur() {
  const { pid } = Route.useParams();
  const { state } = useDemo();
  const [player, setPlayer] = useState<RosterPlayer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const charger = async () => {
    try {
      setPlayer(await api.coachPlayer(pid));
      setError(null);
    } catch (err) {
      setError(apiMessage(err));
    }
  };

  useEffect(() => {
    void charger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid]);

  const sessions = useMemo(() => player?.sessions ?? [], [player]);
  const analyses = useMemo(() => {
    const ids = new Set(sessions.flatMap((s) => s.vues.map((v) => `${s.id}:${v.id}`)));
    return state.analyses
      .filter((a) => ids.has(a.id))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [sessions, state.analyses]);

  if (error) {
    return (
      <div className="space-y-4">
        <BackLink />
        <p role="alert" className="panel bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      </div>
    );
  }
  if (!player)
    return <p className="p-8 text-center text-muted-foreground">Chargement du profil…</p>;

  return (
    <div className="space-y-6">
      <BackLink />
      <PageHeader
        eyebrow="Profil joueur"
        title={player.fullName}
        actions={
          <>
            <AlertDialog open={open} onOpenChange={setOpen}>
              <AlertDialogTrigger asChild>
                <Button variant="outline">
                  <Pencil /> Modifier la fiche
                </Button>
              </AlertDialogTrigger>
              <EditPlayer
                player={player}
                onClose={() => setOpen(false)}
                onSaved={async () => {
                  await charger();
                  toast.success("Fiche joueur mise à jour.");
                }}
              />
            </AlertDialog>
            <Button asChild variant="clay">
              <Link to="/coach/seances" search={{ player: player.id }}>
                <UploadCloud /> Importer une vidéo
              </Link>
            </Button>
          </>
        }
      >
        {player.email || "Sans e-mail"} · {LEVEL_LABEL[player.level]} · {player.club ?? "Sans club"}
      </PageHeader>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <CoachStat label="Analyses" value={analyses.length} />
        <CoachStat
          label="Fiabilité moyenne"
          value={player.fiabilite != null ? `${player.fiabilite}/100` : null}
        />
        <CoachStat
          label="Dernière analyse"
          value={player.lastAnalysisAt ? formatDate(player.lastAnalysisAt) : "—"}
        />
        <CoachStat label="Vidéos" value={sessions.reduce((n, s) => n + s.vues.length, 0)} />
      </div>

      <section className="panel flex items-start gap-4 p-5">
        <UserAvatar name={player.fullName} size="lg" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-medium">{player.fullName}</p>
          <p className="text-sm text-muted-foreground">
            {player.heightCm ? `${player.heightCm} cm` : "Taille non renseignée"} ·{" "}
            {player.hand === "gauche" ? "Gaucher" : "Droitier"}
          </p>
          <p className="mt-2 text-sm">
            <span className="font-medium">Notes techniques : </span>
            {player.notes ?? "Aucune note pour le moment."}
          </p>
          {player.coachName ? (
            <p className="text-xs text-muted-foreground">Coach référent : {player.coachName}</p>
          ) : null}
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section className="space-y-3">
          <h2 className="font-display text-2xl">Historique des analyses</h2>
          {analyses.length ? (
            <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {analyses.map((a) => (
                <VideoCard key={a.id} analysis={a} />
              ))}
            </div>
          ) : (
            <EmptyState icon={FileVideo} title="Aucune analyse">
              Importe une séance filmée pour lancer l'analyse en 8 étapes.
            </EmptyState>
          )}

          <div className="panel space-y-2 p-5">
            <h2 className="font-display text-xl">Détail de l'historique</h2>
            {sessions.map((s) => (
              <SessionRow key={s.id} session={s} />
            ))}
            {!sessions.length ? (
              <p className="text-sm text-muted-foreground">Aucune séance enregistrée.</p>
            ) : null}
          </div>
        </section>

        <div className="space-y-5">
          <section className="panel space-y-3 p-5">
            <h2 className="flex items-center gap-2 font-display text-xl">
              <CalendarClock className="size-5 text-clay" aria-hidden="true" /> Séances à venir
            </h2>
            {player.upcoming.length ? (
              <ul className="grid gap-2">
                {player.upcoming.map((s) => (
                  <li key={s.id} className="rounded-2xl bg-surface p-3 text-sm">
                    <p className="font-medium">{s.label}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDate(s.date, true)} {s.court ? `· ${s.court}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Aucune séance planifiée.</p>
            )}
          </section>

          <section className="panel space-y-3 p-5">
            <h2 className="font-display text-xl">Vidéos et création d'analyse</h2>
            {sessions.length ? (
              <ul className="grid gap-2">
                {sessions.flatMap((s) =>
                  s.vues.map((v) => (
                    <li key={`${s.id}:${v.id}`} className="rounded-2xl bg-surface p-3 text-sm">
                      <p className="font-medium">
                        {s.nom} — {v.label}
                      </p>
                      <p className="text-xs text-muted-foreground">{formatDate(s.date)}</p>
                      <Button asChild variant="mint" size="sm" className="mt-2">
                        <Link to="/analyses/$id" params={{ id: `${s.id}:${v.id}` }}>
                          Créer l'analyse
                        </Link>
                      </Button>
                    </li>
                  )),
                )}
              </ul>
            ) : (
              <Button asChild variant="clay" className="w-fit">
                <Link to="/coach/seances" search={{ player: player.id }}>
                  <Plus /> Importer une vidéo
                </Link>
              </Button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function BackLink() {
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-3">
      <Link to="/coach/joueurs">
        <ArrowLeft /> Mes joueurs
      </Link>
    </Button>
  );
}

function SessionRow({ session }: { session: SessionResume }) {
  const manuel = session.resultat_manuel as { statut?: WorkflowStatus } | null | undefined;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface p-3 text-sm">
      <div>
        <p className="font-medium">{session.nom}</p>
        <p className="text-xs text-muted-foreground">{formatDate(session.date, true)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">{session.etat}</span>
        <FiabiliteBadge value={session.fiabilite ?? null} compact />
        <StatutTravail statut={manuel?.statut} />
      </div>
    </div>
  );
}

function EditPlayer({
  player,
  onClose,
  onSaved,
}: {
  player: RosterPlayer;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [fullName, setFullName] = useState(player.fullName);
  const [height, setHeight] = useState(player.heightCm ? String(player.heightCm) : "");
  const [level, setLevel] = useState<Level>(player.level);
  const [club, setClub] = useState(player.club ?? "");
  const [notes, setNotes] = useState(player.notes ?? "");
  const [upcoming, setUpcoming] = useState(player.upcoming);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.coachUpdatePlayer(player.id, {
        fullName,
        heightCm: height ? Number(height) : null,
        level,
        club: club || null,
        notes: notes || null,
        upcoming,
      });
      onClose();
      await onSaved();
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialogContent className="max-h-[90vh] overflow-y-auto">
      <AlertDialogHeader>
        <AlertDialogTitle>Modifier la fiche</AlertDialogTitle>
        <AlertDialogDescription>
          Le rattachement au coach et l'e-mail du compte ne sont pas modifiables ici.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="edit-name">Nom et prénom</Label>
          <Input
            id="edit-name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
            minLength={2}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="edit-height">Taille (cm)</Label>
          <Input
            id="edit-height"
            inputMode="numeric"
            value={height}
            onChange={(e) => setHeight(e.target.value.replace(/\D/g, "").slice(0, 3))}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="edit-level">Niveau</Label>
          <Select value={level} onValueChange={(v) => setLevel(v as Level)}>
            <SelectTrigger id="edit-level">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(LEVEL_LABEL) as Level[]).map((k) => (
                <SelectItem key={k} value={k}>
                  {LEVEL_LABEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="edit-club">Club</Label>
          <Input id="edit-club" value={club} onChange={(e) => setClub(e.target.value)} />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="edit-notes">Notes techniques</Label>
          <Textarea
            id="edit-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={600}
          />
        </div>
        <div className="space-y-2 sm:col-span-2">
          <div className="flex items-center justify-between">
            <Label>Séances à venir</Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                setUpcoming((prev) => [
                  ...prev,
                  {
                    id: crypto.randomUUID(),
                    date: new Date().toISOString(),
                    label: "Nouvelle séance",
                    court: "",
                  },
                ])
              }
            >
              <Plus /> Ajouter
            </Button>
          </div>
          {upcoming.map((s, i) => (
            <div key={s.id} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_10rem_auto]">
              <Input
                aria-label={`Libellé séance ${i + 1}`}
                value={s.label}
                onChange={(e) =>
                  setUpcoming((prev) =>
                    prev.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                  )
                }
              />
              <Input
                aria-label={`Date séance ${i + 1}`}
                type="date"
                value={s.date.slice(0, 10)}
                onChange={(e) =>
                  setUpcoming((prev) =>
                    prev.map((x, j) =>
                      j === i ? { ...x, date: new Date(e.target.value).toISOString() } : x,
                    ),
                  )
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Retirer séance ${i + 1}`}
                onClick={() => setUpcoming((prev) => prev.filter((_, j) => j !== i))}
              >
                ×
              </Button>
            </div>
          ))}
        </div>
        {error ? (
          <p
            role="alert"
            className="rounded-2xl bg-danger-soft px-3 py-2 text-sm text-destructive sm:col-span-2"
          >
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <AlertDialogCancel type="button">Annuler</AlertDialogCancel>
          <AlertDialogAction asChild>
            <Button type="submit" variant="clay" disabled={busy}>
              {busy ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </AlertDialogAction>
        </div>
      </form>
    </AlertDialogContent>
  );
}
