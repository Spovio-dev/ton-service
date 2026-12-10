import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, BriefcaseBusiness, Eye, EyeOff, ShieldCheck, UserRound } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import thumbImpact from "@/assets/serve-impact.jpg";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Logo } from "@/components/spovio/Logo";
import { useDemo } from "@/lib/demo/store";
import { api, apiMessage } from "@/lib/api";
import { HEIGHT_MAX, HEIGHT_MIN, validateHeight } from "@/lib/demo/rules";
import {
  ADMIN_EMAIL,
  DEMO_ADMIN_PASSWORD,
  DEMO_COACH_EMAIL,
  DEMO_COACH_PASSWORD,
  DEMO_PLAYER_EMAIL,
  DEMO_PLAYER_PASSWORD,
} from "@/lib/demo/seed";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  mode: z.enum(["connexion", "inscription"]).optional(),
});

export const Route = createFileRoute("/connexion")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "Connexion — Spovio" },
      {
        name: "description",
        content:
          "Connecte-toi ou crée ton compte joueur Spovio pour suivre l'analyse de ton service.",
      },
      { property: "og:title", content: "Connexion — Spovio" },
      { property: "og:description", content: "Connecte-toi ou crée ton compte joueur Spovio." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ConnexionPage,
});

function ConnexionPage() {
  const { mode = "connexion" } = Route.useSearch();
  const navigate = useNavigate();
  const { ready, me, isAdmin, isCoach } = useDemo();

  useEffect(() => {
    if (ready && me)
      navigate({ to: isAdmin ? "/admin" : isCoach ? "/coach" : "/tableau-de-bord", replace: true });
  }, [ready, me, isAdmin, isCoach, navigate]);

  return (
    <div className="mx-auto grid min-h-screen max-w-[1400px] gap-5 p-3 md:grid-cols-[1fr_1.05fr] md:p-5">
      <aside className="panel-court relative hidden overflow-hidden md:flex md:flex-col md:justify-between md:p-10">
        <Logo tone="light" />
        <div className="space-y-6">
          <img
            src={thumbImpact}
            alt="Joueuse au moment de l'impact au service"
            className="aspect-[16/10] w-full rounded-3xl object-cover shadow-lift"
          />
          <h2 className="font-display text-4xl leading-tight">
            Chaque service, <span className="accent-serif text-ball">mieux</span> compris.
          </h2>
          <p className="max-w-md text-court-muted">
            Tes vidéos, les scores IA des 8 étapes et les conseils de ton entraîneur, au même
            endroit.
          </p>
        </div>
      </aside>

      <main className="flex flex-col">
        <div className="flex items-center justify-between p-2">
          <Button asChild variant="ghost" size="sm">
            <Link to="/">
              <ArrowLeft /> Accueil
            </Link>
          </Button>
          <span className="md:hidden">
            <Logo />
          </span>
        </div>
        <div className="flex flex-1 items-center justify-center p-2 md:p-8">
          <div className="w-full max-w-md space-y-6">
            <div
              role="tablist"
              aria-label="Choix du formulaire"
              className="grid grid-cols-2 rounded-full bg-card p-1 shadow-soft"
            >
              {(["connexion", "inscription"] as const).map((m) => (
                <Link
                  key={m}
                  to="/connexion"
                  search={{ mode: m }}
                  role="tab"
                  aria-selected={mode === m}
                  className={cn(
                    "flex h-11 items-center justify-center rounded-full text-sm font-medium transition-colors",
                    mode === m
                      ? "bg-court text-court-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m === "connexion" ? "Se connecter" : "Créer un compte joueur"}
                </Link>
              ))}
            </div>
            {ready ? (
              mode === "connexion" ? (
                <LoginForm />
              ) : (
                <SignupForm />
              )
            ) : (
              <div className="h-80 animate-pulse rounded-3xl bg-card" />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function PasswordInput({
  id,
  value,
  onChange,
  autoComplete,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={show ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        required
        className="pr-12"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? "Masquer le mot de passe" : "Afficher le mot de passe"}
        className="absolute top-1/2 right-1 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted"
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

function LoginForm() {
  const { refresh } = useDemo();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const acc = await api.login(email, password);
      await refresh();
      toast.success(`Bon retour, ${acc.fullName.split(" ")[0] ?? ""} !`);
      navigate({
        to: acc.role === "admin" ? "/admin" : acc.role === "coach" ? "/coach" : "/tableau-de-bord",
      });
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const fill = (e: string, p: string) => {
    setEmail(e);
    setPassword(p);
    setError(null);
  };

  return (
    <form onSubmit={submit} className="panel space-y-5 p-6 md:p-8" noValidate>
      <div>
        <h1 className="font-display text-3xl">Bon retour</h1>
        <p className="mt-1 text-sm text-muted-foreground">Connecte-toi pour voir tes analyses.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="email">E-mail</Label>
        <Input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
        />
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Mot de passe</Label>
          <button
            type="button"
            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            onClick={() =>
              toast.info(
                "Demande à ton entraîneur de réinitialiser ton mot de passe depuis « Admin > Comptes ».",
              )
            }
          >
            Mot de passe oublié ?
          </button>
        </div>
        <PasswordInput
          id="password"
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />
      </div>
      {error ? (
        <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" className="w-full" size="lg" disabled={busy}>
        {busy ? "Connexion…" : "Se connecter"}
      </Button>

      <div className="space-y-2 border-t pt-5">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Accès rapide démo
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => fill(DEMO_PLAYER_EMAIL, DEMO_PLAYER_PASSWORD)}
          >
            <UserRound /> Compte joueur
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => fill(ADMIN_EMAIL, DEMO_ADMIN_PASSWORD)}
          >
            <ShieldCheck /> Compte admin
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => fill(DEMO_COACH_EMAIL, DEMO_COACH_PASSWORD)}
          >
            <BriefcaseBusiness /> Compte coach
          </Button>
        </div>
      </div>
    </form>
  );
}

function SignupForm() {
  const { refresh } = useDemo();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [height, setHeight] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const heightNum = height ? Number(height) : null;
  const heightErr = height ? validateHeight(heightNum) : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.signup({ fullName, email, password, heightCm: heightNum });
      await refresh();
      toast.success("Compte joueur créé. Bienvenue sur Spovio !");
      navigate({ to: "/tableau-de-bord" });
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="panel space-y-5 p-6 md:p-8" noValidate>
      <div>
        <h1 className="font-display text-3xl">Créer un compte joueur</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Ton compte est « Membre ». Le rôle Coach est attribué ensuite par l'admin.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="name">Nom et prénom</Label>
        <Input
          id="name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          autoComplete="name"
          required
          maxLength={80}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="su-email">E-mail</Label>
        <Input
          id="su-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
          maxLength={120}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
        <div className="space-y-2">
          <Label htmlFor="su-password">Mot de passe</Label>
          <PasswordInput
            id="su-password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
          />
          <p className="text-xs text-muted-foreground">6 caractères minimum.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="height">Taille (cm)</Label>
          <Input
            id="height"
            inputMode="numeric"
            value={height}
            onChange={(e) => setHeight(e.target.value.replace(/\D/g, "").slice(0, 3))}
            placeholder="178"
            aria-invalid={!!heightErr}
            aria-describedby="height-help"
          />
          <p
            id="height-help"
            className={cn("text-xs", heightErr ? "text-destructive" : "text-muted-foreground")}
          >
            {heightErr ?? `${HEIGHT_MIN}–${HEIGHT_MAX}, facultatif`}
          </p>
        </div>
      </div>
      {error ? (
        <p role="alert" className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant="clay" className="w-full" size="lg" disabled={busy}>
        {busy ? "Création…" : "Créer mon compte"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        Les comptes admin sont créés par l'entraîneur.
      </p>
    </form>
  );
}
