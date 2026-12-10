import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Inbox, UserPlus, Users } from "lucide-react";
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
import { CoachStat, FiabiliteBadge, PlayerCard, StatutTravail } from "@/components/spovio/coach";
import { api, apiMessage } from "@/lib/api";
import { formatDate, LEVEL_LABEL } from "@/lib/spovio";
import type { CoachInboxItem, Level, RosterPlayer } from "@/lib/demo/types";

export const Route = createFileRoute("/_app/coach/joueurs")({
  head: () => ({
    meta: [
      { title: "Mes joueurs — Spovio" },
      { name: "description", content: "Joueurs dont tu es le coach référent et analyses reçues." },
    ],
  }),
  component: MesJoueurs,
});

function MesJoueurs() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // La fiche joueur est une route enfant : elle prend toute la place sans la liste.
  if (pathname !== "/coach/joueurs" && pathname !== "/coach/joueurs/") return <Outlet />;
  return <ListeJoueurs />;
}

function ListeJoueurs() {
  const [players, setPlayers] = useState<RosterPlayer[]>([]);
  const [inbox, setInbox] = useState<CoachInboxItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const charger = useCallback(async () => {
    try {
      const [p, i] = await Promise.all([api.coachPlayers(), api.coachInbox()]);
      setPlayers(p);
      setInbox(i);
      setError(null);
    } catch (err) {
      setError(apiMessage(err));
    }
  }, []);

  useEffect(() => {
    void charger();
  }, [charger]);

  const analysesRecues = inbox.length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Espace coach"
        title="Mes joueurs"
        actions={
          <AlertDialog open={open} onOpenChange={setOpen}>
            <AlertDialogTrigger asChild>
              <Button variant="clay">
                <UserPlus /> Ajouter un joueur
              </Button>
            </AlertDialogTrigger>
            <AddPlayer
              onClose={() => setOpen(false)}
              onCreated={async () => {
                await charger();
                toast.success("Joueur ajouté et rattaché à ton effectif.");
              }}
            />
          </AlertDialog>
        }
      >
        Seules les fiches dont tu es le coach référent apparaissent ici. Ajouter un joueur te
        rattache automatiquement comme coach.
      </PageHeader>

      {error ? (
        <p role="alert" className="panel bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <CoachStat label="Joueurs suivis" value={players.length} />
        <CoachStat
          label="Analyses reçues"
          value={analysesRecues}
          hint="Envoyées par tes joueurs ou créées par toi"
        />
      </div>

      <section className="space-y-3">
        <h2 className="font-display text-2xl">Effectif rattaché</h2>
        {players.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {players.map((p) => (
              <PlayerCard key={p.id} player={p} />
            ))}
          </div>
        ) : (
          <EmptyState icon={Users} title="Aucun joueur suivi">
            Utilise « Ajouter un joueur » pour créer sa fiche avec toi comme coach référent.
          </EmptyState>
        )}
      </section>

      <section className="panel space-y-3 p-5">
        <h2 className="flex items-center gap-2 font-display text-2xl">
          <Inbox className="size-5 text-clay" aria-hidden="true" /> Analyses reçues
        </h2>
        {inbox.length ? (
          <ul className="grid gap-2 lg:grid-cols-2">
            {inbox.map((item) => (
              <li key={item.id} className="rounded-2xl bg-surface p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link
                      to="/analyses/$id"
                      params={{ id: item.id }}
                      className="font-medium hover:underline"
                    >
                      {item.title}
                    </Link>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {item.playerName ?? "Joueur non rattaché"} · {formatDate(item.date, true)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <FiabiliteBadge value={item.fiabilite} compact />
                    <StatutTravail statut={item.statut} />
                  </div>
                </div>
                {item.score != null ? (
                  <p className="mt-2 text-xs text-muted-foreground tabular">
                    Score saisi : {item.score}/100
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Tes joueurs n'ont envoyé aucune vidéo.
          </p>
        )}
      </section>
    </div>
  );
}

function AddPlayer({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [height, setHeight] = useState("");
  const [level, setLevel] = useState<Level>("loisir");
  const [club, setClub] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.coachAddPlayer({
        fullName,
        ...(email ? { email } : {}),
        heightCm: height ? Number(height) : null,
        level,
        club: club || null,
        notes: notes || null,
      });
      setFullName("");
      setEmail("");
      setHeight("");
      setNotes("");
      onClose();
      await onCreated();
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Ajouter un joueur</AlertDialogTitle>
        <AlertDialogDescription>
          La fiche est créée dans ton effectif avec toi comme coach référent. L'e-mail est
          facultatif : si un compte Membre existe, la fiche lui est liée.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="player-name">Nom et prénom</Label>
          <Input
            id="player-name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
            minLength={2}
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="player-email">E-mail</Label>
          <Input
            id="player-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="prenom@spovio.net"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="player-height">Taille (cm)</Label>
          <Input
            id="player-height"
            inputMode="numeric"
            value={height}
            onChange={(e) => setHeight(e.target.value.replace(/\D/g, "").slice(0, 3))}
            placeholder="178"
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="player-level">Niveau</Label>
          <Select value={level} onValueChange={(v) => setLevel(v as Level)}>
            <SelectTrigger id="player-level">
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
          <Label htmlFor="player-club">Club</Label>
          <Input
            id="player-club"
            value={club}
            onChange={(e) => setClub(e.target.value)}
            placeholder="TC La Marsa"
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="player-notes">Notes techniques</Label>
          <Textarea
            id="player-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            maxLength={600}
            placeholder="Axes de travail, forces, points à surveiller…"
          />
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
              {busy ? "Ajout…" : "Ajouter"}
            </Button>
          </AlertDialogAction>
        </div>
      </form>
    </AlertDialogContent>
  );
}
