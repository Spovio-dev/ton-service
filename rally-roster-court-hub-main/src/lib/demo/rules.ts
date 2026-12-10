import type {
  Account,
  Activity,
  ActivityAction,
  Analysis,
  AnalysisStatus,
  AppNotification,
  CameraView,
  DemoState,
  EtapeResult,
  Hand,
  Level,
  NotificationKind,
  Result,
  Role,
  ThumbKey,
} from "./types";

export const HEIGHT_MIN = 120;
export const HEIGHT_MAX = 230;
export const PASSWORD_MIN = 6;
export const ETAPE_COUNT = 8;

export function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

const fail = (error: string): Result => ({ ok: false, error });
const ok = (state: DemoState): Result => ({ ok: true, state });

export function validateHeight(value: number | null | undefined): string | null {
  if (value == null || Number.isNaN(value)) return null;
  if (!Number.isInteger(value) || value < HEIGHT_MIN || value > HEIGHT_MAX) {
    return `La taille doit être comprise entre ${HEIGHT_MIN} et ${HEIGHT_MAX} cm.`;
  }
  return null;
}

export function validateEmail(email: string): string | null {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? null : "Adresse e-mail invalide.";
}

export function validatePassword(pw: string): string | null {
  return pw.length >= PASSWORD_MIN
    ? null
    : `Le mot de passe doit faire au moins ${PASSWORD_MIN} caractères.`;
}

export function emptyEtapes(): EtapeResult[] {
  return Array.from({ length: ETAPE_COUNT }, () => ({ score: null, comment: "" }));
}

/** Global score = rounded mean of the stages that have a score. */
export function globalScore(etapes: EtapeResult[]): number | null {
  const scored = etapes.map((e) => e.score).filter((s): s is number => s != null);
  if (!scored.length) return null;
  return Math.round(scored.reduce((a, b) => a + b, 0) / scored.length);
}

export function findAccount(state: DemoState, id: string | null): Account | undefined {
  return id ? state.accounts.find((a) => a.id === id) : undefined;
}

export function isAdmin(state: DemoState, id: string | null): boolean {
  return findAccount(state, id)?.role === "admin";
}

function log(
  state: DemoState,
  userId: string,
  action: ActivityAction,
  actorId: string | null,
  detail: string | null,
  now: Date,
): DemoState {
  const user = findAccount(state, userId);
  const entry: Activity = {
    id: uid(),
    userId,
    userName: user?.fullName ?? "Compte supprimé",
    actorId,
    action,
    detail,
    createdAt: now.toISOString(),
  };
  return { ...state, activity: [entry, ...state.activity] };
}

function notify(
  state: DemoState,
  userId: string,
  kind: NotificationKind,
  title: string,
  body: string,
  analysisId: string | null,
  now: Date,
): DemoState {
  const n: AppNotification = {
    id: uid(),
    userId,
    kind,
    title,
    body,
    analysisId,
    read: false,
    createdAt: now.toISOString(),
  };
  return { ...state, notifications: [n, ...state.notifications] };
}

export interface NewAccountInput {
  fullName: string;
  email: string;
  password: string;
  heightCm?: number | null;
  hand?: Hand;
  level?: Level;
  club?: string | null;
  role?: Role;
}

function buildAccount(state: DemoState, input: NewAccountInput, now: Date): Account | string {
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  if (fullName.length < 2) return "Indique ton nom et prénom.";
  const emailErr = validateEmail(email);
  if (emailErr) return emailErr;
  const pwErr = validatePassword(input.password);
  if (pwErr) return pwErr;
  const hErr = validateHeight(input.heightCm ?? null);
  if (hErr) return hErr;
  if (state.accounts.some((a) => a.email === email))
    return "Un compte existe déjà avec cet e-mail.";
  return {
    id: uid(),
    fullName,
    email,
    password: input.password,
    role: input.role ?? "player",
    heightCm: input.heightCm ?? null,
    hand: input.hand ?? "droite",
    level: input.level ?? "loisir",
    club: input.club?.trim() || null,
    active: true,
    createdAt: now.toISOString(),
    lastLoginAt: null,
  };
}

/** Public signup always creates a player account and opens its session. */
export function signUp(state: DemoState, input: NewAccountInput, now = new Date()): Result {
  const acc = buildAccount(state, { ...input, role: "player" }, now);
  if (typeof acc === "string") return fail(acc);
  let s: DemoState = {
    ...state,
    accounts: [...state.accounts, { ...acc, lastLoginAt: now.toISOString() }],
    sessionUserId: acc.id,
  };
  s = log(s, acc.id, "compte_cree", acc.id, null, now);
  s = notify(
    s,
    acc.id,
    "compte",
    "Bienvenue sur Spovio",
    "Envoie ta première vidéo de service pour obtenir ton analyse en 8 étapes.",
    null,
    now,
  );
  return ok(s);
}

export function signIn(
  state: DemoState,
  email: string,
  password: string,
  now = new Date(),
): Result {
  const acc = state.accounts.find((a) => a.email === email.trim().toLowerCase());
  if (!acc || acc.password !== password) return fail("E-mail ou mot de passe incorrect.");
  if (!acc.active) return fail("Ce compte est suspendu. Contacte ton entraîneur.");
  let s: DemoState = {
    ...state,
    sessionUserId: acc.id,
    accounts: state.accounts.map((a) =>
      a.id === acc.id ? { ...a, lastLoginAt: now.toISOString() } : a,
    ),
  };
  s = log(s, acc.id, "connexion", acc.id, null, now);
  return ok(s);
}

export function signOut(state: DemoState, now = new Date()): Result {
  if (!state.sessionUserId) return ok(state);
  const s = log(state, state.sessionUserId, "deconnexion", state.sessionUserId, null, now);
  return ok({ ...s, sessionUserId: null });
}

export function updateProfile(
  state: DemoState,
  actorId: string,
  patch: Partial<Pick<Account, "fullName" | "heightCm" | "hand" | "level" | "club">>,
  now = new Date(),
): Result {
  const me = findAccount(state, actorId);
  if (!me) return fail("Session expirée.");
  if (patch.fullName !== undefined && patch.fullName.trim().length < 2)
    return fail("Nom trop court.");
  const hErr = validateHeight(patch.heightCm ?? null);
  if (hErr) return fail(hErr);
  let s: DemoState = {
    ...state,
    accounts: state.accounts.map((a) => (a.id === actorId ? { ...a, ...patch } : a)),
  };
  s = log(s, actorId, "profil_modifie", actorId, null, now);
  return ok(s);
}

export function changePassword(
  state: DemoState,
  actorId: string,
  current: string,
  next: string,
): Result {
  const me = findAccount(state, actorId);
  if (!me) return fail("Session expirée.");
  if (me.password !== current) return fail("Mot de passe actuel incorrect.");
  const err = validatePassword(next);
  if (err) return fail(err);
  return ok({
    ...state,
    accounts: state.accounts.map((a) => (a.id === actorId ? { ...a, password: next } : a)),
  });
}

// ---------- Analyses ----------

export interface NewAnalysisInput {
  title: string;
  heightCm: number | null;
  cameraView: CameraView;
  videoName: string | null;
  videoSize: number;
  durationS: number;
  thumb?: ThumbKey;
}

export function createAnalysis(
  state: DemoState,
  actorId: string,
  input: NewAnalysisInput,
  now = new Date(),
): Result {
  const me = findAccount(state, actorId);
  if (!me) return fail("Session expirée.");
  if (!me.active) return fail("Ton compte est suspendu.");
  if (!input.videoName) return fail("Ajoute une vidéo du service.");
  const hErr = validateHeight(input.heightCm);
  if (hErr) return fail(hErr);
  const thumbs: ThumbKey[] = ["trophy", "impact", "finish"];
  const a: Analysis = {
    id: uid(),
    userId: actorId,
    title: input.title.trim() || `Service du ${now.toLocaleDateString("fr-FR")}`,
    heightCm: input.heightCm,
    cameraView: input.cameraView,
    status: "en_attente",
    videoName: input.videoName,
    videoSize: input.videoSize,
    durationS: input.durationS,
    thumb: input.thumb ?? thumbs[state.analyses.length % thumbs.length] ?? "trophy",
    etapes: emptyEtapes(),
    score: null,
    fiabilite: null,
    workflowStatus: null,
    coachNotes: null,
    createdAt: now.toISOString(),
    analysedAt: null,
  };
  let s: DemoState = { ...state, analyses: [a, ...state.analyses] };
  s = log(s, actorId, "analyse_envoyee", actorId, a.title, now);
  return ok(s);
}

export function deleteAnalysis(
  state: DemoState,
  actorId: string,
  analysisId: string,
  now = new Date(),
): Result {
  const a = state.analyses.find((x) => x.id === analysisId);
  if (!a) return fail("Analyse introuvable.");
  if (a.userId !== actorId && !isAdmin(state, actorId)) return fail("Action réservée.");
  let s: DemoState = {
    ...state,
    analyses: state.analyses.filter((x) => x.id !== analysisId),
    notifications: state.notifications.map((n) =>
      n.analysisId === analysisId ? { ...n, analysisId: null } : n,
    ),
  };
  s = log(s, a.userId, "analyse_supprimee", actorId, a.title, now);
  return ok(s);
}

export interface ResultInput {
  status: AnalysisStatus;
  etapes: EtapeResult[];
  coachNotes: string | null;
}

/** Only an admin enters serve results. Publishing notifies the player. */
export function saveResult(
  state: DemoState,
  actorId: string,
  analysisId: string,
  input: ResultInput,
  now = new Date(),
): Result {
  if (!isAdmin(state, actorId)) return fail("Seul l'admin peut saisir les résultats.");
  const a = state.analyses.find((x) => x.id === analysisId);
  if (!a) return fail("Analyse introuvable.");
  if (input.etapes.length !== ETAPE_COUNT) return fail("Il faut exactement 8 étapes.");
  for (const e of input.etapes) {
    if (e.score != null && (e.score < 0 || e.score > 100 || !Number.isFinite(e.score))) {
      return fail("Chaque score d'étape doit être entre 0 et 100.");
    }
  }
  if (input.status === "terminee" && input.etapes.every((e) => e.score == null)) {
    return fail("Renseigne au moins un score d'étape avant de publier.");
  }
  const notes = input.coachNotes?.trim() || null;
  const updated: Analysis = {
    ...a,
    status: input.status,
    etapes: input.etapes.map((e) => ({ score: e.score, comment: e.comment.trim() })),
    score: globalScore(input.etapes),
    coachNotes: notes,
    analysedAt:
      input.status === "terminee"
        ? a.status === "terminee"
          ? a.analysedAt
          : now.toISOString()
        : a.analysedAt,
  };
  let s: DemoState = {
    ...state,
    analyses: state.analyses.map((x) => (x.id === analysisId ? updated : x)),
  };
  if (a.status !== input.status) {
    s = log(s, a.userId, `analyse_${input.status}` as ActivityAction, actorId, a.title, now);
    if (input.status === "terminee") {
      s = notify(
        s,
        a.userId,
        "resultat",
        `Résultat disponible : ${a.title}`,
        `Score global ${updated.score}/100. Ouvre l'analyse pour voir les 8 étapes.`,
        a.id,
        now,
      );
    } else if (input.status === "erreur") {
      s = notify(
        s,
        a.userId,
        "info",
        `Vidéo inexploitable : ${a.title}`,
        "Renvoie une vidéo plus nette, joueur entier dans le cadre.",
        a.id,
        now,
      );
    }
  } else if (notes && notes !== a.coachNotes) {
    s = notify(
      s,
      a.userId,
      "commentaire",
      "Nouveau commentaire de l'entraîneur",
      notes.slice(0, 160),
      a.id,
      now,
    );
  }
  return ok(s);
}

export function removeVideoFile(
  state: DemoState,
  actorId: string,
  analysisId: string,
  now = new Date(),
): Result {
  if (!isAdmin(state, actorId)) return fail("Action réservée à l'admin.");
  const a = state.analyses.find((x) => x.id === analysisId);
  if (!a || !a.videoName) return fail("Fichier introuvable.");
  let s: DemoState = {
    ...state,
    analyses: state.analyses.map((x) =>
      x.id === analysisId ? { ...x, videoName: null, videoSize: 0 } : x,
    ),
  };
  s = log(s, a.userId, "fichier_supprime", actorId, a.videoName, now);
  return ok(s);
}

// ---------- Admin: accounts ----------

function guardAdminOnOther(state: DemoState, actorId: string, targetId: string): string | null {
  if (!isAdmin(state, actorId)) return "Action réservée à l'admin.";
  if (!findAccount(state, targetId)) return "Compte introuvable.";
  if (actorId === targetId) return "Tu ne peux pas faire cette action sur ton propre compte.";
  return null;
}

export function adminCreateAccount(
  state: DemoState,
  actorId: string,
  input: NewAccountInput,
  now = new Date(),
): Result {
  if (!isAdmin(state, actorId)) return fail("Action réservée à l'admin.");
  const acc = buildAccount(state, input, now);
  if (typeof acc === "string") return fail(acc);
  let s: DemoState = { ...state, accounts: [...state.accounts, acc] };
  s = log(s, acc.id, "compte_cree", actorId, null, now);
  s = notify(
    s,
    acc.id,
    "compte",
    "Bienvenue sur Spovio",
    "Ton entraîneur t'a créé un compte.",
    null,
    now,
  );
  return ok(s);
}

export function setRole(
  state: DemoState,
  actorId: string,
  targetId: string,
  role: Role,
  now = new Date(),
): Result {
  const err = guardAdminOnOther(state, actorId, targetId);
  if (err) return fail(err);
  let s: DemoState = {
    ...state,
    accounts: state.accounts.map((a) => (a.id === targetId ? { ...a, role } : a)),
  };
  s = log(s, targetId, "role_modifie", actorId, role === "admin" ? "Admin" : "Joueur", now);
  return ok(s);
}

export function setActive(
  state: DemoState,
  actorId: string,
  targetId: string,
  active: boolean,
  now = new Date(),
): Result {
  const err = guardAdminOnOther(state, actorId, targetId);
  if (err) return fail(err);
  let s: DemoState = {
    ...state,
    accounts: state.accounts.map((a) => (a.id === targetId ? { ...a, active } : a)),
  };
  s = log(s, targetId, active ? "compte_reactive" : "compte_suspendu", actorId, null, now);
  return ok(s);
}

export function resetPassword(
  state: DemoState,
  actorId: string,
  targetId: string,
  next: string,
  now = new Date(),
): Result {
  const err = guardAdminOnOther(state, actorId, targetId);
  if (err) return fail(err);
  const pwErr = validatePassword(next);
  if (pwErr) return fail(pwErr);
  let s: DemoState = {
    ...state,
    accounts: state.accounts.map((a) => (a.id === targetId ? { ...a, password: next } : a)),
  };
  s = log(s, targetId, "mot_de_passe_reinitialise", actorId, null, now);
  return ok(s);
}

export function deleteAccount(
  state: DemoState,
  actorId: string,
  targetId: string,
  now = new Date(),
): Result {
  const err = guardAdminOnOther(state, actorId, targetId);
  if (err) return fail(err);
  const target = findAccount(state, targetId)!;
  let s = log(state, targetId, "compte_supprime", actorId, target.email, now);
  s = {
    ...s,
    accounts: s.accounts.filter((a) => a.id !== targetId),
    analyses: s.analyses.filter((a) => a.userId !== targetId),
    notifications: s.notifications.filter((n) => n.userId !== targetId),
  };
  return ok(s);
}

export function markNotificationsRead(state: DemoState, actorId: string, ids?: string[]): Result {
  return ok({
    ...state,
    notifications: state.notifications.map((n) =>
      n.userId === actorId && (!ids || ids.includes(n.id)) ? { ...n, read: true } : n,
    ),
  });
}
