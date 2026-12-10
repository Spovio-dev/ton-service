import type {
  Account,
  Activity,
  Analysis,
  AnalysisStatus,
  AppNotification,
  BackendResultat,
  CameraView,
  CoachInboxItem,
  CoachOverview,
  EtapeResult,
  ResultInput,
  Role,
  RosterPlayer,
  WorkflowStatus,
} from "@/lib/demo/types";

const TOKEN_KEY = "spovio-token";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers });
  const data: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      data && typeof data === "object" && "erreur" in data
        ? String((data as { erreur: unknown }).erreur)
        : `Erreur ${response.status}`;
    throw new ApiError(message, response.status);
  }
  return data as T;
}

/** Nettoie un message technique pour l'utilisateur. */
export function apiMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Le serveur Spovio ne répond pas. Lance `python app.py` dans le dossier backend.";
}

// ----------------------------------------------------------------réponses backend

interface SessionResume {
  id: string;
  nom: string;
  date: string;
  taille_cm: number | null;
  etat: string;
  thumb: string | null;
  mode: string;
  user_id: string | null;
  poids?: number;
  resultat_manuel?: ResultatManuelBrut | null;
  coach_id?: string | null;
  player_id?: string | null;
  player_name?: string | null;
  prive?: boolean;
  fiabilite?: number | null;
  vues: Array<{ id: string; label: string; etat: string }>;
}

interface VideoDetail {
  id: string;
  fichier: string;
  brute: string;
  label: string;
  label_auto: boolean;
  crop: string;
  debut: number | null;
  fin: number | null;
  etat: string;
  etape?: string;
  progression?: number;
  erreur?: string | null;
  resultat?: BackendResultat;
}

interface SessionDetail extends SessionResume {
  videos: VideoDetail[];
  resultat_manuel?: ResultatManuelBrut | null;
}

interface ResultatManuelBrut {
  status: AnalysisStatus;
  statut?: WorkflowStatus;
  etapes: EtapeResult[];
  coach_notes: string | null;
  updated_at?: string;
  updated_by?: string;
}

interface ResultatManuel {
  status: AnalysisStatus;
  statut?: WorkflowStatus | undefined;
  etapes: EtapeResult[];
  coachNotes: string | null;
  updatedAt?: string | undefined;
  updatedBy?: string | undefined;
}

interface AdminFile {
  sid: string;
  vid: string;
  name: string;
  size: number;
  type: string;
  date: string;
  owner: Account | null;
  session: string;
  label: string;
  url: string;
}

const STATUS_BACKEND: Record<string, AnalysisStatus> = {
  "en attente": "en_attente",
  "en cours": "en_analyse",
  terminé: "terminee",
  erreur: "erreur",
  interrompu: "erreur",
};

const THUMB_KEYS = ["trophy", "impact", "finish"] as const;
const COMMENT_PREFIX = { correct: "✓", surveiller: "⚠", erreur: "✕", na: "—" } as const;

function normaliserStatut(etat: string): AnalysisStatus {
  return STATUS_BACKEND[etat] ?? "en_attente";
}

function cameraDepuisResultat(resultat: BackendResultat | undefined, crop: string): CameraView {
  const vue = (resultat?.vue_auto ?? "").toLowerCase();
  if (vue.includes("latérale") || vue.includes("laterale") || vue.includes("profil"))
    return "profil";
  if (vue.includes("arrière") || vue.includes("arriere") || vue.includes("dos")) return "dos";
  if (vue.includes("face")) return "face";
  if (crop === "gauche" || crop === "droite") return "profil";
  return "auto";
}

function commentaire(resultat: BackendResultat | undefined, index: number): string {
  const etape = resultat?.etapes?.[index];
  if (!etape?.commentaires?.length) return "";
  return etape.commentaires
    .slice(0, 2)
    .map((c) => `${COMMENT_PREFIX[c.statut] ?? "•"} ${c.titre}${c.detail ? ` — ${c.detail}` : ""}`)
    .join(" · ");
}

/** Traduction des jugements du pipeline en score IA (jamais saisi à la main). */
const SCORE_JUGEMENT: Record<string, number> = {
  correct: 100,
  ok: 100,
  surveiller: 60,
  attention: 60,
  erreur: 20,
};

function scoreIaEtape(resultat: BackendResultat | undefined, index: number): number | null {
  const etape = resultat?.etapes?.[index];
  if (!etape) return null;
  const notes: number[] = [
    ...(etape.commentaires ?? [])
      .map((c) => SCORE_JUGEMENT[c.statut])
      .filter((n): n is number => n != null),
    ...(etape.tuiles ?? [])
      .filter((t) => t.fiable !== false)
      .map((t) => SCORE_JUGEMENT[t.statut])
      .filter((n): n is number => n != null),
  ];
  if (notes.length) return Math.round(notes.reduce((a, b) => a + b, 0) / notes.length);
  // Aucun critère mesurable : on ne invente pas de note technique, on affiche
  // la part de mesures fiables comme indicateur de qualité d'analyse.
  const tuiles = etape.tuiles ?? [];
  if (!tuiles.length) return null;
  return Math.round((tuiles.filter((t) => t.fiable).length / tuiles.length) * 100);
}

function etapesDepuisBackend(
  resultat: BackendResultat | undefined,
  manuel: ResultatManuelBrut | undefined | null,
): EtapeResult[] {
  return Array.from({ length: 8 }, (_, i) => ({
    score: scoreIaEtape(resultat, i),
    comment: manuel?.etapes?.[i]?.comment?.trim() || commentaire(resultat, i),
  }));
}

function scoreGlobal(etapes: EtapeResult[]): number | null {
  const scores = etapes.map((e) => e.score).filter((s): s is number => s != null);
  if (!scores.length) return null;
  return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
}

/** Fiabilité du pipeline : part des tuiles marquées fiables. Jamais inventée. */
export function fiabiliteResultat(resultat: BackendResultat | null | undefined): number | null {
  const tuiles = (resultat?.etapes ?? []).flatMap((e) => e.tuiles ?? []);
  if (!tuiles.length) return null;
  return Math.round((tuiles.filter((t) => t.fiable).length / tuiles.length) * 100);
}

function analyserManuel(brut: ResultatManuelBrut | undefined | null): ResultatManuel | null {
  if (!brut) return null;
  return {
    status: brut.status,
    statut: brut.statut,
    etapes: brut.etapes ?? [],
    coachNotes: brut.coach_notes ?? null,
    updatedAt: brut.updated_at,
    updatedBy: brut.updated_by,
  };
}

function construireAnalyse(
  session: SessionResume,
  video: Pick<
    VideoDetail,
    | "id"
    | "fichier"
    | "label"
    | "crop"
    | "debut"
    | "fin"
    | "etat"
    | "etape"
    | "progression"
    | "erreur"
    | "resultat"
  >,
  index: number,
  detailComplet: boolean,
): Analysis {
  const resultat = detailComplet ? (video.resultat ?? null) : null;
  const manuel = analyserManuel(session.resultat_manuel);
  const etapes = etapesDepuisBackend(resultat ?? undefined, session.resultat_manuel);
  const status = normaliserStatut(video.etat);
  // Le détail Flask renvoie `videos`, le résumé renvoie `vues` : accepter les deux.
  const nombreVues = session.vues?.length ?? (session as SessionDetail).videos?.length ?? 1;
  const poidsParVue = Math.round((session.poids ?? 0) / Math.max(1, nombreVues));
  return {
    id: `${session.id}:${video.id}`,
    userId: session.user_id ?? "u-admin",
    playerId: session.player_id ?? null,
    title: nombreVues > 1 ? `${session.nom} — ${video.label}` : session.nom,
    heightCm: session.taille_cm,
    cameraView: cameraDepuisResultat(resultat ?? undefined, video.crop),
    status,
    videoName: video.fichier,
    videoSize: poidsParVue,
    durationS:
      Math.round(resultat?.duree ?? (video.fin && video.debut ? video.fin - video.debut : 0)) || 8,
    thumb: THUMB_KEYS[index % THUMB_KEYS.length] ?? "trophy",
    etapes,
    score: scoreGlobal(etapes),
    fiabilite: session.fiabilite ?? fiabiliteResultat(resultat),
    workflowStatus: manuel?.statut ?? null,
    coachNotes: manuel?.coachNotes ?? null,
    createdAt: session.date,
    analysedAt: status === "terminee" ? session.date : null,
    backend: {
      sessionId: session.id,
      videoId: video.id,
      etat: video.etat,
      etape: video.etape,
      progression: video.progression,
      erreur: video.erreur ?? null,
      resultat,
      resultatManuel: manuel,
    },
  };
}

function analyserSession(session: SessionResume, complet: boolean): Analysis[] {
  const videos =
    (session as SessionDetail).videos ??
    session.vues.map((v) => ({
      id: v.id,
      fichier: v.label,
      label: v.label,
      crop: "auto",
      debut: null,
      fin: null,
      etat: v.etat,
      resultat: undefined,
    }));
  return videos.map((v, i) => construireAnalyse(session, v, i, complet));
}

// ---------------------------------------------------------------- API publique

export interface SignupInput {
  fullName: string;
  email: string;
  password: string;
  heightCm?: number | null;
  hand?: string;
  level?: string;
  club?: string | null;
}

/** Une vidéo d'une même séance filmée, avec sa vue déclarée par l'utilisateur. */
export interface UploadFichier {
  file: File;
  cameraView: CameraView;
}

export interface UploadInput {
  files: UploadFichier[];
  title: string;
  heightCm: number | null;
  autoCut: boolean;
}

export interface UploadResult {
  /** Première analyse, où le frontend ouvre la séance après l'import. */
  primary: string;
  /** Toutes les vues créées, pour leur associer les aperçus locaux. */
  ids: string[];
}

/** Une caméra d'une même séance filmée, avec sa vue déclarée par le coach. */
export type CoachUploadFichier = UploadFichier;

export interface AdminAccountInput extends SignupInput {
  role: Role;
}

export interface AdminAccountPatch {
  role?: Role;
  active?: boolean;
  fullName?: string;
  heightCm?: number | null;
  hand?: string;
  level?: string;
  club?: string | null;
}

export interface AdminOverview {
  accounts: number;
  activeAccounts: number;
  sessions: number;
  storage: number;
  failures: number;
  activity: Activity[];
}

export interface AdminHistory {
  user: Account;
  sessions: SessionResume[];
  notifications: AppNotification[];
  activity: Activity[];
}

export interface CoachPlayerInput {
  fullName: string;
  email?: string;
  heightCm?: number | null;
  hand?: string;
  level?: string;
  club?: string | null;
  notes?: string | null;
}

export interface CoachPlayerPatch {
  fullName?: string;
  heightCm?: number | null;
  hand?: string;
  level?: string;
  club?: string | null;
  notes?: string | null;
  upcoming?: RosterPlayer["upcoming"];
}

export interface CoachUploadInput {
  files: CoachUploadFichier[];
  title: string;
  playerId: string;
  heightCm: number | null;
  autoCut: boolean;
}

export interface CoachUploadResult {
  /** Première analyse, où le frontend ouvre la séance après l'import. */
  primary: string;
  /** Toutes les vues créées, pour leur associer les aperçus locaux. */
  ids: string[];
}

export interface ComparaisonVideo {
  [key: string]: unknown;
  fichier_a?: string;
  fichier_b?: string;
}

export const api = {
  async ping(): Promise<{ ok: boolean; auth: boolean }> {
    return request("/api/ping");
  },

  async login(email: string, password: string): Promise<Account> {
    const data = await request<{ token: string; user: Account }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setToken(data.token);
    return data.user;
  },

  async signup(input: SignupInput): Promise<Account> {
    const data = await request<{ token: string; user: Account }>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(input),
    });
    setToken(data.token);
    return data.user;
  },

  async logout(): Promise<void> {
    try {
      await request("/api/auth/logout", { method: "POST" });
    } finally {
      setToken(null);
    }
  },

  async me(): Promise<Account> {
    const data = await request<{ user: Account }>("/api/auth/me");
    return data.user;
  },

  async updateProfile(
    patch: Partial<Pick<Account, "fullName" | "heightCm" | "hand" | "level" | "club">>,
  ): Promise<Account> {
    const data = await request<{ user: Account }>("/api/auth/me", {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return data.user;
  },

  async changePassword(current: string, next: string): Promise<void> {
    await request("/api/auth/password", {
      method: "POST",
      body: JSON.stringify({ current, next }),
    });
  },

  async listAnalyses(): Promise<Analysis[]> {
    const sessions = await request<SessionResume[]>("/api/me/sessions");
    // Le résumé Flask ne contient pas resultat.json : sans détail, les listes et
    // le dashboard joueur afficheraient « pas encore de score » alors que le
    // pipeline a terminé. On charge donc le détail de chaque séance autorisée.
    const parSession = await Promise.all(
      sessions.map(async (s) => {
        try {
          const detail = await request<SessionDetail>(`/api/me/sessions/${s.id}`);
          return analyserSession(detail, true);
        } catch {
          return analyserSession(s, false);
        }
      }),
    );
    return parSession.flat();
  },

  async getAnalysis(id: string): Promise<Analysis | null> {
    const [sid, vid] = id.split(":");
    if (!sid || !vid) return null;
    const session = await request<SessionDetail>(`/api/me/sessions/${sid}`);
    const analyses = analyserSession(session, true);
    return analyses.find((a) => a.id === id) ?? null;
  },

  async uploadAnalysis(input: UploadInput): Promise<UploadResult> {
    const form = new FormData();
    for (const { file, cameraView } of input.files) {
      form.append("videos", file);
      form.append("labels", cameraView === "auto" ? "auto" : cameraView);
      form.append("crops", cameraView === "auto" ? "auto" : "entiere");
    }
    form.append("nom", input.title);
    form.append("garder_temps", input.autoCut ? "1" : "0");
    if (input.heightCm != null) form.append("taille_cm", String(input.heightCm));
    const data = await request<{ id: string; videos: string[] }>("/api/me/sessions", {
      method: "POST",
      body: form,
    });
    const ids = (data.videos.length ? data.videos : ["v1"]).map((v) => `${data.id}:${v}`);
    return { primary: ids[0]!, ids };
  },

  async deleteAnalysis(id: string): Promise<void> {
    const [sid, vid] = id.split(":");
    if (!sid || !vid) return;
    try {
      await request(`/api/me/sessions/${sid}/${vid}`, { method: "DELETE" });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        await request(`/api/me/sessions/${sid}`, { method: "DELETE" });
      } else throw error;
    }
  },

  async saveResult(id: string, input: ResultInput, asCoach = false): Promise<void> {
    const [sid] = id.split(":");
    const base = asCoach ? "/api/coach" : "/api/admin";
    await request(`${base}/sessions/${sid}/resultat`, {
      method: "PUT",
      body: JSON.stringify({
        status: input.status,
        statut: input.statut,
        etapes: input.etapes,
        coachNotes: input.coachNotes,
      }),
    });
  },

  async team(): Promise<Account[]> {
    return request("/api/team");
  },

  async teamRoster(): Promise<RosterPlayer[]> {
    return request("/api/team/roster");
  },

  async coachOverview(): Promise<CoachOverview> {
    return request("/api/coach/overview");
  },

  async coachPlayers(): Promise<RosterPlayer[]> {
    return request("/api/coach/players");
  },

  async coachAddPlayer(input: CoachPlayerInput): Promise<RosterPlayer> {
    const data = await request<{ player: RosterPlayer }>("/api/coach/players", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return data.player;
  },

  async coachPlayer(pid: string): Promise<RosterPlayer | null> {
    try {
      const data = await request<{ player: RosterPlayer }>(`/api/coach/players/${pid}`);
      return data.player;
    } catch (error) {
      if (error instanceof ApiError && (error.status === 403 || error.status === 404)) return null;
      throw error;
    }
  },

  async coachUpdatePlayer(pid: string, patch: CoachPlayerPatch): Promise<RosterPlayer> {
    const data = await request<{ player: RosterPlayer }>(`/api/coach/players/${pid}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return data.player;
  },

  async coachInbox(): Promise<CoachInboxItem[]> {
    return request("/api/coach/inbox");
  },

  async coachUploadAnalysis(input: CoachUploadInput): Promise<CoachUploadResult> {
    const form = new FormData();
    for (const { file, cameraView } of input.files) {
      form.append("videos", file);
      form.append("labels", cameraView === "auto" ? "auto" : cameraView);
      form.append("crops", cameraView === "auto" ? "auto" : "entiere");
    }
    form.append("nom", input.title);
    form.append("player_id", input.playerId);
    form.append("garder_temps", input.autoCut ? "1" : "0");
    if (input.heightCm != null) form.append("taille_cm", String(input.heightCm));
    const data = await request<{ id: string; videos: string[] }>("/api/coach/sessions", {
      method: "POST",
      body: form,
    });
    const ids = (data.videos.length ? data.videos : ["v1"]).map((v) => `${data.id}:${v}`);
    return { primary: ids[0]!, ids };
  },

  async comparerVideos(a: File, b: File): Promise<ComparaisonVideo> {
    const form = new FormData();
    form.append("videos", a);
    form.append("videos", b);
    return request("/api/comparer", { method: "POST", body: form });
  },

  async comparerAnalyses(a: string, b: string): Promise<ComparaisonVideo> {
    return request("/api/coach/comparer", {
      method: "POST",
      body: JSON.stringify({ a, b }),
    });
  },

  async listNotifications(): Promise<AppNotification[]> {
    return request("/api/notifications");
  },

  async markNotificationsRead(ids?: string[]): Promise<void> {
    await request("/api/notifications/read", {
      method: "POST",
      body: JSON.stringify({ ids: ids ?? [] }),
    });
  },

  async adminOverview(): Promise<AdminOverview> {
    return request("/api/admin/overview");
  },

  async adminAccounts(): Promise<Account[]> {
    return request("/api/admin/accounts");
  },

  async adminCreateAccount(input: AdminAccountInput): Promise<Account> {
    const data = await request<{ user: Account }>("/api/admin/accounts", {
      method: "POST",
      body: JSON.stringify(input),
    });
    return data.user;
  },

  async adminUpdateAccount(uid: string, patch: AdminAccountPatch): Promise<Account> {
    const data = await request<{ user: Account }>(`/api/admin/accounts/${uid}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    return data.user;
  },

  async adminResetPassword(uid: string): Promise<string> {
    const data = await request<{ password: string }>(`/api/admin/accounts/${uid}/reset-password`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    return data.password;
  },

  async adminDeleteAccount(uid: string): Promise<void> {
    await request(`/api/admin/accounts/${uid}`, { method: "DELETE" });
  },

  async adminFiles(): Promise<AdminFile[]> {
    return request("/api/admin/files");
  },

  async adminDeleteFile(sid: string, vid: string, name: string): Promise<void> {
    await request(`/api/admin/files/${sid}/${vid}/${encodeURIComponent(name)}`, {
      method: "DELETE",
    });
  },

  async adminHistory(uid: string): Promise<AdminHistory> {
    return request(`/api/admin/history/${uid}`);
  },

  /** Construit l'URL d'un fichier produit par le pipeline (jeton joint pour les séances privées). */
  fileUrl(sid: string, vid: string, name: string, download = false): string {
    const params = new URLSearchParams();
    if (download) params.set("dl", "1");
    const token = getToken();
    if (token) params.set("token", token);
    const query = params.toString();
    return `/files/${sid}/${vid}/${encodeURIComponent(name)}${query ? `?${query}` : ""}`;
  },

  /** URL du bilan PDF, avec le jeton nécessaire aux séances privées. */
  bilanUrl(sid: string, vid: string, download = false): string {
    const params = new URLSearchParams();
    if (download) params.set("dl", "1");
    const token = getToken();
    if (token) params.set("token", token);
    const query = params.toString();
    return `/api/sessions/${sid}/${vid}/bilan.pdf${query ? `?${query}` : ""}`;
  },
};

export type { AdminFile };
