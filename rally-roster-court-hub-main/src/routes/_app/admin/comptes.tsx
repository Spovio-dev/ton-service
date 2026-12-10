import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  BriefcaseBusiness,
  KeyRound,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  UserRound,
} from "lucide-react";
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
import { UserAvatar } from "@/components/spovio/UserAvatar";
import { api, apiMessage } from "@/lib/api";
import { useDemo, useMe } from "@/lib/demo/store";
import { formatDate, LEVEL_LABEL } from "@/lib/spovio";
import type { Account, Role } from "@/lib/demo/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/admin/comptes")({
  head: () => ({
    meta: [
      { title: "Gestion des comptes — Spovio" },
      { name: "description", content: "Gestion des comptes joueurs, coachs et admins." },
    ],
  }),
  component: ComptesPage,
});

function ComptesPage() {
  const me = useMe();
  const { refresh } = useDemo();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState<"tous" | Role>("tous");
  const [actif, setActif] = useState<"tous" | "actif" | "suspendu">("tous");
  const [error, setError] = useState<string | null>(null);

  const charger = async () => {
    try {
      setAccounts(await api.adminAccounts());
      setError(null);
    } catch (err) {
      setError(apiMessage(err));
    }
  };

  useEffect(() => {
    void charger();
  }, []);

  const filtered = useMemo(
    () =>
      accounts.filter((a) => {
        const q = search.trim().toLowerCase();
        return (
          (!q || a.fullName.toLowerCase().includes(q) || a.email.toLowerCase().includes(q)) &&
          (role === "tous" || a.role === role) &&
          (actif === "tous" || (actif === "actif" ? a.active : !a.active))
        );
      }),
    [accounts, search, role, actif],
  );

  const modifier = async (uid: string, patch: Parameters<typeof api.adminUpdateAccount>[1]) => {
    try {
      await api.adminUpdateAccount(uid, patch);
      await charger();
      await refresh();
      toast.success("Compte mis à jour.");
    } catch (err) {
      toast.error(apiMessage(err));
    }
  };

  const reinitialiser = async (a: Account) => {
    try {
      const password = await api.adminResetPassword(a.id);
      toast.success(`Mot de passe temporaire pour ${a.fullName} : ${password}`);
    } catch (err) {
      toast.error(apiMessage(err));
    }
  };

  const supprimer = async (a: Account) => {
    try {
      await api.adminDeleteAccount(a.id);
      await charger();
      await refresh();
      toast.success("Compte et séances supprimés.");
    } catch (err) {
      toast.error(apiMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Gestion des comptes"
        actions={<CreateAccount onCreated={charger} />}
      >
        Membres, coachs et admins du backend Spovio. Régler un compte sur « Coach » crée ou met à
        jour sa fiche dans l'effectif avec son e-mail.
      </PageHeader>

      {error ? (
        <p role="alert" className="panel bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <section className="panel overflow-hidden">
        <div className="flex flex-wrap gap-3 border-b p-4">
          <div className="relative min-w-56 flex-1">
            <Search
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              className="pl-9"
              placeholder="Rechercher un nom ou un e-mail"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Rechercher un compte"
            />
          </div>
          <Select value={role} onValueChange={(v) => setRole(v as "tous" | Role)}>
            <SelectTrigger className="w-40" aria-label="Filtrer par rôle">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tous">Tous les rôles</SelectItem>
              <SelectItem value="player">Membre</SelectItem>
              <SelectItem value="coach">Coach</SelectItem>
              <SelectItem value="admin">Admin</SelectItem>
            </SelectContent>
          </Select>
          <Select value={actif} onValueChange={(v) => setActif(v as "tous" | "actif" | "suspendu")}>
            <SelectTrigger className="w-40" aria-label="Filtrer par statut">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tous">Tous les statuts</SelectItem>
              <SelectItem value="actif">Actif</SelectItem>
              <SelectItem value="suspendu">Suspendu</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <ul className="divide-y md:hidden">
          {filtered.map((a) => (
            <li key={a.id} className="space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  <UserAvatar name={a.fullName} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{a.fullName}</p>
                    <p className="truncate text-xs text-muted-foreground">{a.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={a.id === me.id}
                  onClick={() => void modifier(a.id, { active: !a.active })}
                  className={cn(
                    "shrink-0 rounded-full px-2.5 py-1 text-xs",
                    a.active ? "bg-mint-soft text-court" : "bg-danger-soft text-destructive",
                  )}
                >
                  {a.active ? "Actif" : "Suspendu"}
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                {a.heightCm ? `${a.heightCm} cm` : "—"} · {LEVEL_LABEL[a.level]} · {a.club ?? "—"} ·{" "}
                {a.lastLoginAt ? formatDate(a.lastLoginAt, true) : "Jamais"}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Select
                  value={a.role}
                  onValueChange={(v) => void modifier(a.id, { role: v as Role })}
                  disabled={a.id === me.id}
                >
                  <SelectTrigger className="h-9 w-32" aria-label={`Rôle de ${a.fullName}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="player">Membre</SelectItem>
                    <SelectItem value="coach">Coach</SelectItem>
                    <SelectItem value="admin">Admin</SelectItem>
                  </SelectContent>
                </Select>
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Réinitialiser le mot de passe de ${a.fullName}`}
                    onClick={() => void reinitialiser(a)}
                  >
                    <KeyRound />
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Supprimer ${a.fullName}`}
                        disabled={a.id === me.id}
                      >
                        <Trash2 />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Supprimer {a.fullName} ?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Ses séances et ses fichiers seront aussi supprimés du backend.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => void supprimer(a)}
                          className="bg-destructive text-destructive-foreground"
                        >
                          Supprimer
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-surface text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3">Compte</th>
                <th className="px-4 py-3">Rôle</th>
                <th className="px-4 py-3">Statut</th>
                <th className="px-4 py-3">Profil</th>
                <th className="px-4 py-3">Dernière connexion</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <UserAvatar name={a.fullName} size="sm" />
                      <div className="min-w-0">
                        <p className="font-medium">{a.fullName}</p>
                        <p className="truncate text-xs text-muted-foreground">{a.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Select
                      value={a.role}
                      onValueChange={(v) => void modifier(a.id, { role: v as Role })}
                      disabled={a.id === me.id}
                    >
                      <SelectTrigger className="h-9 w-32" aria-label={`Rôle de ${a.fullName}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="player">Membre</SelectItem>
                        <SelectItem value="coach">Coach</SelectItem>
                        <SelectItem value="admin">Admin</SelectItem>
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      disabled={a.id === me.id}
                      onClick={() => void modifier(a.id, { active: !a.active })}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-xs",
                        a.active ? "bg-mint-soft text-court" : "bg-danger-soft text-destructive",
                      )}
                    >
                      {a.active ? "Actif" : "Suspendu"}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {a.heightCm ? `${a.heightCm} cm` : "—"} · {LEVEL_LABEL[a.level]}
                    <span className="block">{a.club ?? "—"}</span>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {a.lastLoginAt ? formatDate(a.lastLoginAt, true) : "Jamais"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Réinitialiser le mot de passe de ${a.fullName}`}
                        onClick={() => void reinitialiser(a)}
                      >
                        <KeyRound />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Supprimer ${a.fullName}`}
                            disabled={a.id === me.id}
                          >
                            <Trash2 />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Supprimer {a.fullName} ?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Ses séances et ses fichiers seront aussi supprimés du backend.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => void supprimer(a)}
                              className="bg-destructive text-destructive-foreground"
                            >
                              Supprimer
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              Aucun compte ne correspond à ces filtres.
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function CreateAccount({ onCreated }: { onCreated: () => void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("player");
  const [height, setHeight] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.adminCreateAccount({
        fullName,
        email,
        password,
        role,
        heightCm: height ? Number(height) : null,
      });
      setOpen(false);
      setFullName("");
      setEmail("");
      setPassword("");
      setHeight("");
      await onCreated();
      toast.success("Compte créé.");
    } catch (err) {
      setError(apiMessage(err));
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button variant="clay">
          <UserPlus /> Nouveau compte
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Créer un compte</AlertDialogTitle>
          <AlertDialogDescription>
            Le joueur pourra se connecter immédiatement.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="new-name">Nom et prénom</Label>
            <Input
              id="new-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              minLength={2}
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="new-email">E-mail</Label>
            <Input
              id="new-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-password">Mot de passe</Label>
            <Input
              id="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              required
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="new-height">Taille (cm)</Label>
            <Input
              id="new-height"
              inputMode="numeric"
              value={height}
              onChange={(e) => setHeight(e.target.value.replace(/\D/g, "").slice(0, 3))}
              placeholder="178"
            />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="new-role">Rôle</Label>
            <Select value={role} onValueChange={(v) => setRole(v as Role)}>
              <SelectTrigger id="new-role">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="player">
                  <UserRound /> Membre
                </SelectItem>
                <SelectItem value="coach">
                  <BriefcaseBusiness /> Coach
                </SelectItem>
                <SelectItem value="admin">
                  <ShieldCheck /> Admin
                </SelectItem>
              </SelectContent>
            </Select>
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
            <Button type="submit" variant="clay">
              Créer
            </Button>
          </div>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
