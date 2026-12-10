import type {
  Account,
  Activity,
  Analysis,
  AppNotification,
  DemoState,
  EtapeResult,
  ThumbKey,
} from "./types";
import { emptyEtapes, globalScore } from "./rules";

export const ADMIN_EMAIL = "wael.nouira@spovio.net";
export const DEMO_ADMIN_PASSWORD = "admin2026";
export const DEMO_COACH_EMAIL = "coach@spovio.net";
export const DEMO_COACH_PASSWORD = "coach2026";
export const DEMO_PLAYER_EMAIL = "mahmoud@spovio.net";
export const DEMO_PLAYER_PASSWORD = "joueur2026";

const day = 86_400_000;

function ago(now: Date, days: number, hours = 0): string {
  return new Date(now.getTime() - days * day - hours * 3_600_000).toISOString();
}

const COMMENTS = [
  "Appuis stables, bon écart des pieds.",
  "Lancer un peu trop à gauche, vise 1 h.",
  "Rotation des épaules à amplifier.",
  "Boucle complète, coude bien haut.",
  "Poussée des jambes encore timide.",
  "Contact haut, bras bien tendu.",
  "Pronation présente, garde-la.",
  "Réception équilibrée dans le terrain.",
];

function etapes(scores: number[]): EtapeResult[] {
  return scores.map((score, i) => ({ score, comment: COMMENTS[i] ?? "" }));
}

export function createSeed(now = new Date()): DemoState {
  const acc = (p: Partial<Account> & Pick<Account, "id" | "fullName" | "email">): Account => ({
    password: DEMO_PLAYER_PASSWORD,
    role: "player",
    heightCm: null,
    hand: "droite",
    level: "loisir",
    club: "TC La Marsa",
    active: true,
    createdAt: ago(now, 60),
    lastLoginAt: ago(now, 1),
    ...p,
  });

  const accounts: Account[] = [
    acc({
      id: "u-admin",
      fullName: "Wael Nouira",
      email: ADMIN_EMAIL,
      password: DEMO_ADMIN_PASSWORD,
      role: "admin",
      heightCm: 181,
      level: "pro",
      createdAt: ago(now, 120),
      lastLoginAt: ago(now, 0, 2),
    }),
    acc({
      id: "u-coach",
      fullName: "Claire Ben Amor",
      email: DEMO_COACH_EMAIL,
      password: DEMO_COACH_PASSWORD,
      role: "coach",
      heightCm: 170,
      level: "pro",
      createdAt: ago(now, 100),
    }),
    acc({
      id: "u-mahmoud",
      fullName: "Mahmoud Ben Ali",
      email: DEMO_PLAYER_EMAIL,
      heightCm: 178,
      level: "competition",
      lastLoginAt: ago(now, 0, 5),
    }),
    acc({
      id: "u-sarra",
      fullName: "Sarra Trabelsi",
      email: "sarra@spovio.net",
      heightCm: 172,
      hand: "gauche",
      level: "competition",
      createdAt: ago(now, 45),
    }),
    acc({
      id: "u-yassine",
      fullName: "Yassine Gharbi",
      email: "yassine@spovio.net",
      heightCm: 185,
      createdAt: ago(now, 30),
      lastLoginAt: ago(now, 3),
    }),
    acc({
      id: "u-lina",
      fullName: "Lina Haddad",
      email: "lina@spovio.net",
      heightCm: 165,
      level: "debutant",
      createdAt: ago(now, 12),
      lastLoginAt: ago(now, 2),
    }),
    acc({
      id: "u-karim",
      fullName: "Karim Jaziri",
      email: "karim@spovio.net",
      heightCm: 190,
      level: "pro",
      club: "Club Ennasr",
      createdAt: ago(now, 90),
      lastLoginAt: ago(now, 6),
    }),
    acc({
      id: "u-ines",
      fullName: "Inès Mansour",
      email: "ines@spovio.net",
      heightCm: 170,
      active: false,
      createdAt: ago(now, 75),
      lastLoginAt: ago(now, 40),
    }),
  ];

  const an = (
    id: string,
    userId: string,
    title: string,
    daysAgo: number,
    thumb: ThumbKey,
    status: Analysis["status"],
    scores: number[] | null,
    notes: string | null = null,
    camera: Analysis["cameraView"] = "profil",
  ): Analysis => {
    const e = scores ? etapes(scores) : emptyEtapes();
    const owner = accounts.find((a) => a.id === userId);
    return {
      id,
      userId,
      title,
      heightCm: owner?.heightCm ?? null,
      cameraView: camera,
      status,
      videoName: `${title.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.mp4`,
      videoSize: Math.round((18 + ((id.length * 7) % 40)) * 1024 * 1024),
      durationS: 6 + (id.length % 9),
      thumb,
      etapes: e,
      score: globalScore(e),
      fiabilite: null,
      workflowStatus: status === "terminee" ? "validee" : "brouillon",
      coachNotes: notes,
      createdAt: ago(now, daysAgo, 3),
      analysedAt: status === "terminee" ? ago(now, Math.max(0, daysAgo - 1)) : null,
    };
  };

  const analyses: Analysis[] = [
    an("a-1", "u-mahmoud", "Service 1 — match amical", 0, "trophy", "en_attente", null),
    an(
      "a-2",
      "u-mahmoud",
      "Premier service, côté égalité",
      3,
      "impact",
      "terminee",
      [82, 64, 71, 78, 58, 80, 74, 77],
      "Gros progrès sur le contact. Travaille la poussée des jambes : 3 séries de 10 sauts groupés avant chaque séance.",
      "profil",
    ),
    an(
      "a-3",
      "u-mahmoud",
      "Second service lifté",
      9,
      "finish",
      "terminee",
      [75, 60, 66, 70, 52, 72, 69, 71],
      "Le lancer part trop derrière la tête, garde-le devant toi.",
      "dos",
    ),
    an(
      "a-4",
      "u-mahmoud",
      "Service slicé, côté avantage",
      17,
      "trophy",
      "terminee",
      [70, 55, 62, 66, 49, 68, 65, 70],
      null,
      "face",
    ),
    an("a-5", "u-sarra", "Service à plat — entraînement", 1, "impact", "en_analyse", null),
    an(
      "a-6",
      "u-sarra",
      "Service kick",
      6,
      "trophy",
      "terminee",
      [88, 79, 84, 86, 81, 90, 85, 83],
      "Très propre. Prochaine étape : varier les zones.",
    ),
    an("a-7", "u-yassine", "Tournoi U21 — tour 1", 2, "finish", "en_attente", null),
    an("a-8", "u-yassine", "Série d'échauffement", 11, "impact", "erreur", null, null, "auto"),
    an(
      "a-9",
      "u-lina",
      "Mon premier service",
      4,
      "trophy",
      "terminee",
      [62, 48, 55, 51, 44, 58, 50, 60],
      "Bon début ! On travaille d'abord le lancer de balle.",
    ),
    an(
      "a-10",
      "u-karim",
      "Service ace — finale",
      5,
      "impact",
      "terminee",
      [92, 88, 90, 91, 89, 94, 90, 88],
      null,
    ),
    an(
      "a-11",
      "u-karim",
      "Service extérieur",
      13,
      "finish",
      "terminee",
      [89, 85, 87, 88, 86, 91, 87, 86],
      null,
    ),
  ];

  const notifications: AppNotification[] = [
    {
      id: "n-1",
      userId: "u-mahmoud",
      kind: "resultat",
      title: "Résultat disponible : Premier service, côté égalité",
      body: "Score global 73/100. Ouvre l'analyse pour voir les 8 étapes.",
      analysisId: "a-2",
      read: false,
      createdAt: ago(now, 2, 4),
    },
    {
      id: "n-2",
      userId: "u-mahmoud",
      kind: "commentaire",
      title: "Nouveau commentaire de l'entraîneur",
      body: "Le lancer part trop derrière la tête, garde-le devant toi.",
      analysisId: "a-3",
      read: false,
      createdAt: ago(now, 8),
    },
    {
      id: "n-3",
      userId: "u-mahmoud",
      kind: "info",
      title: "Séance vidéo jeudi 18 h",
      body: "Wael a programmé une séance d'analyse au court central.",
      analysisId: null,
      read: true,
      createdAt: ago(now, 10),
    },
    {
      id: "n-4",
      userId: "u-mahmoud",
      kind: "compte",
      title: "Bienvenue sur Spovio",
      body: "Envoie ta première vidéo de service pour obtenir ton analyse en 8 étapes.",
      analysisId: null,
      read: true,
      createdAt: ago(now, 60),
    },
  ];
  for (const a of accounts.filter((x) => x.id !== "u-mahmoud" && x.role === "player")) {
    notifications.push({
      id: `n-w-${a.id}`,
      userId: a.id,
      kind: "compte",
      title: "Bienvenue sur Spovio",
      body: "Envoie ta première vidéo de service pour obtenir ton analyse en 8 étapes.",
      analysisId: null,
      read: true,
      createdAt: a.createdAt,
    });
  }

  const activity: Activity[] = [];
  const push = (
    userId: string,
    action: Activity["action"],
    createdAt: string,
    detail: string | null = null,
    actorId: string | null = userId,
  ) => {
    const u = accounts.find((a) => a.id === userId);
    activity.push({
      id: `l-${activity.length}`,
      userId,
      userName: u?.fullName ?? "—",
      actorId,
      action,
      detail,
      createdAt,
    });
  };
  for (const a of accounts) push(a.id, "compte_cree", a.createdAt);
  for (const a of analyses) {
    push(a.userId, "analyse_envoyee", a.createdAt, a.title);
    if (a.status === "terminee" && a.analysedAt)
      push(a.userId, "analyse_terminee", a.analysedAt, a.title, "u-admin");
    if (a.status === "erreur") push(a.userId, "analyse_erreur", ago(now, 10), a.title, "u-admin");
    if (a.status === "en_analyse")
      push(a.userId, "analyse_en_analyse", ago(now, 0, 6), a.title, "u-admin");
  }
  for (const a of accounts) if (a.lastLoginAt) push(a.id, "connexion", a.lastLoginAt);
  push("u-ines", "compte_suspendu", ago(now, 20), null, "u-admin");
  activity.sort((x, y) => y.createdAt.localeCompare(x.createdAt));

  return { version: 1, accounts, analyses, notifications, activity, sessionUserId: null };
}
