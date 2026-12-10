import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { KeyRound, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/spovio/PageHeader";
import { UserAvatar } from "@/components/spovio/UserAvatar";
import { useDemo, useMe } from "@/lib/demo/store";
import { api, apiMessage } from "@/lib/api";
import { HEIGHT_MAX, HEIGHT_MIN, validateHeight } from "@/lib/demo/rules";
import { LEVEL_LABEL } from "@/lib/spovio";
import type { Hand, Level } from "@/lib/demo/types";

export const Route = createFileRoute("/_app/profil")({
  head: () => ({
    meta: [
      { title: "Mon profil — Spovio" },
      { name: "description", content: "Modifie ton profil et ton mot de passe Spovio." },
    ],
  }),
  component: ProfilePage,
});

function ProfilePage() {
  const me = useMe();
  const { refresh } = useDemo();
  const [fullName, setFullName] = useState(me.fullName);
  const [height, setHeight] = useState(me.heightCm ? String(me.heightCm) : "");
  const [hand, setHand] = useState<Hand>(me.hand);
  const [level, setLevel] = useState<Level>(me.level);
  const [club, setClub] = useState(me.club ?? "");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const h = height ? Number(height) : null;
  const heightErr = h ? validateHeight(h) : null;

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (heightErr) return setError(heightErr);
    setBusy(true);
    setError(null);
    try {
      await api.updateProfile({ fullName, heightCm: h, hand, level, club: club.trim() || null });
      await refresh();
      toast.success("Profil mis à jour.");
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.changePassword(current, next);
      setCurrent("");
      setNext("");
      toast.success("Mot de passe modifié.");
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader eyebrow="Compte" title="Mon profil">
        Ces informations servent à adapter les mesures du service à ta morphologie.
      </PageHeader>

      <section className="panel space-y-5 p-6">
        <div className="flex items-center gap-4 border-b pb-5">
          <UserAvatar name={me.fullName} />
          <div>
            <p className="font-display text-xl">{me.fullName}</p>
            <p className="text-sm text-muted-foreground">
              {me.email} · {me.role === "admin" ? "Admin" : "Joueur"}
            </p>
          </div>
        </div>

        <form onSubmit={saveProfile} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="fullName">Nom et prénom</Label>
            <Input
              id="fullName"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              minLength={2}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="height">Taille (cm)</Label>
            <Input
              id="height"
              inputMode="numeric"
              value={height}
              onChange={(e) => setHeight(e.target.value.replace(/\D/g, "").slice(0, 3))}
              aria-invalid={!!heightErr}
              aria-describedby="height-help"
              placeholder="178"
            />
            <p
              id="height-help"
              className={heightErr ? "text-xs text-destructive" : "text-xs text-muted-foreground"}
            >
              {heightErr ?? `${HEIGHT_MIN}–${HEIGHT_MAX} cm, facultatif`}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="hand">Main frappeuse</Label>
            <Select value={hand} onValueChange={(v) => setHand(v as Hand)}>
              <SelectTrigger id="hand">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="droite">Droite</SelectItem>
                <SelectItem value="gauche">Gauche</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="level">Niveau</Label>
            <Select value={level} onValueChange={(v) => setLevel(v as Level)}>
              <SelectTrigger id="level">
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
          <div className="space-y-2">
            <Label htmlFor="club">Club</Label>
            <Input
              id="club"
              value={club}
              onChange={(e) => setClub(e.target.value)}
              placeholder="TC La Marsa"
            />
          </div>
          {error ? (
            <p
              role="alert"
              className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-destructive sm:col-span-2"
            >
              {error}
            </p>
          ) : null}
          <div className="sm:col-span-2">
            <Button type="submit" variant="clay" disabled={busy || !!heightErr}>
              <UserRound /> Enregistrer le profil
            </Button>
          </div>
        </form>
      </section>

      <section className="panel space-y-4 p-6">
        <h2 className="flex items-center gap-2 font-display text-xl">
          <KeyRound className="size-5 text-clay" aria-hidden="true" /> Mot de passe
        </h2>
        <form onSubmit={savePassword} className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="current-password">Mot de passe actuel</Label>
            <Input
              id="current-password"
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="next-password">Nouveau mot de passe</Label>
            <Input
              id="next-password"
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              autoComplete="new-password"
              minLength={6}
              required
            />
            <p className="text-xs text-muted-foreground">6 caractères minimum.</p>
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" variant="outline" disabled={busy || !current || next.length < 6}>
              Modifier le mot de passe
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
