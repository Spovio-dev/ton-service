import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Clapperboard, MessageSquareText, TrendingUp } from "lucide-react";
import courtHero from "@/assets/court-hero.jpg";
import thumbTrophy from "@/assets/serve-trophy.jpg";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/spovio/Logo";
import { ETAPES } from "@/lib/spovio";
import { useDemo } from "@/lib/demo/store";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Spovio — Ton service de tennis découpé en 8 étapes" },
      {
        name: "description",
        content:
          "Envoie la vidéo de ton service, ton entraîneur note les 8 étapes et suit ta progression semaine après semaine.",
      },
      { property: "og:title", content: "Spovio — Ton service de tennis découpé en 8 étapes" },
      {
        property: "og:description",
        content:
          "Envoie la vidéo de ton service, ton entraîneur note les 8 étapes et suit ta progression.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

const STEPS = [
  {
    icon: Clapperboard,
    title: "Filme et envoie",
    text: "Une ou deux vues du même service, de face, de profil ou de dos.",
  },
  {
    icon: MessageSquareText,
    title: "Ton coach note",
    text: "Chaque étape reçoit un score sur 100 et un conseil précis.",
  },
  {
    icon: TrendingUp,
    title: "Progresse",
    text: "Suis tes scores, tes vidéos et tes séances dans un seul espace.",
  },
];

function Landing() {
  const { me, isAdmin } = useDemo();
  return (
    <div className="mx-auto flex min-h-screen max-w-[1400px] flex-col gap-6 p-3 md:p-5">
      <header className="flex flex-col gap-3 px-2 py-2 sm:flex-row sm:items-center sm:justify-between">
        <Logo />
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {me ? (
            <Button asChild variant="default">
              <Link to={isAdmin ? "/admin" : "/tableau-de-bord"}>
                Ouvrir mon espace <ArrowRight />
              </Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost">
                <Link to="/connexion">Se connecter</Link>
              </Button>
              <Button asChild variant="clay">
                <Link to="/connexion" search={{ mode: "inscription" }}>
                  <span className="sm:hidden">Créer un compte</span>
                  <span className="hidden sm:inline">Créer un compte joueur</span>
                </Link>
              </Button>
            </>
          )}
        </div>
      </header>

      <section className="relative overflow-hidden rounded-[2.5rem] shadow-lift">
        <img
          src={courtHero}
          alt="Court de tennis vert au crépuscule"
          className="absolute inset-0 size-full object-cover"
        />
        <div className="absolute inset-0 bg-court-deep/60" />
        <div className="relative grid gap-10 p-8 text-court-foreground md:grid-cols-[1.2fr_1fr] md:p-14">
          <div className="flex flex-col justify-center gap-6">
            <span className="inline-flex w-fit items-center gap-2 rounded-full bg-court-foreground/10 px-3 py-1 text-xs backdrop-blur">
              <span className="size-2 rounded-full bg-ball" /> Analyse vidéo du service
            </span>
            <h1 className="font-display text-5xl leading-[0.95] md:text-7xl">
              Ton service, <span className="accent-serif text-ball">découpé</span>
              <br /> en huit étapes.
            </h1>
            <p className="max-w-lg text-base text-court-muted md:text-lg">
              Envoie ta vidéo, ton entraîneur note chaque étape du geste et tu suis ta progression
              semaine après semaine.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild variant="clay" size="lg">
                <Link to="/connexion" search={{ mode: "inscription" }}>
                  Créer mon compte joueur <ArrowRight />
                </Link>
              </Button>
              <Button asChild variant="glass" size="lg">
                <Link to="/connexion">J'ai déjà un compte</Link>
              </Button>
            </div>
          </div>
          <div className="hidden md:block">
            <div className="panel ml-auto max-w-sm overflow-hidden p-2 text-foreground">
              <img
                src={thumbTrophy}
                alt="Joueuse en position d'armé au service"
                className="aspect-[16/11] w-full rounded-2xl object-cover"
              />
              <div className="space-y-3 p-4">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Premier service, côté égalité</p>
                  <span className="rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success tabular">
                    73/100
                  </span>
                </div>
                <div className="flex h-14 items-end gap-1">
                  {[82, 64, 71, 78, 58, 80, 74, 77].map((v, i) => (
                    <span
                      key={i}
                      className="flex-1 rounded-full"
                      style={{ height: `${v}%`, background: ETAPES[i]?.color }}
                    />
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  « Gros progrès sur le contact. Travaille la poussée des jambes. »
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <article key={title} className="panel flex gap-4 p-6">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-mint-soft text-court">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs text-muted-foreground tabular">0{i + 1}</p>
              <h2 className="font-display text-xl">{title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{text}</p>
            </div>
          </article>
        ))}
      </section>

      <section className="panel p-6 md:p-8" aria-labelledby="etapes-title">
        <h2 id="etapes-title" className="font-display text-2xl">
          Les 8 étapes analysées
        </h2>
        <ol className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
          {ETAPES.map((e) => (
            <li key={e.n} className="rounded-2xl bg-surface p-3">
              <span
                className="flex size-8 items-center justify-center rounded-full text-sm font-semibold text-court-deep"
                style={{ background: e.color }}
              >
                {e.n}
              </span>
              <p className="mt-2 text-sm font-medium">{e.nom}</p>
              <p className="text-xs text-muted-foreground">{e.aide}</p>
            </li>
          ))}
        </ol>
      </section>

      <footer className="px-2 pb-4 text-xs text-muted-foreground">
        Spovio — mesures indicatives, à valider avec l'entraîneur. Version de démonstration.
      </footer>
    </div>
  );
}
