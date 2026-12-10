export type Role = "admin" | "coach" | "player";
export type Hand = "droite" | "gauche";
export type Level = "debutant" | "loisir" | "competition" | "pro";
export type CameraView = "auto" | "face" | "profil" | "dos";
export type AnalysisStatus = "en_attente" | "en_analyse" | "terminee" | "erreur";
/** Statuts de travail du coach ; les scores /100 sont calculés par l'IA. */
export type WorkflowStatus = "brouillon" | "terminee" | "validee" | "a_revoir";
export type ThumbKey = "trophy" | "impact" | "finish";

export interface Account {
  id: string;
  fullName: string;
  email: string;
  /** Demo only — never do this with real accounts. */
  password: string;
  role: Role;
  heightCm: number | null;
  hand: Hand;
  level: Level;
  club: string | null;
  active: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface EtapeResult {
  score: number | null;
  comment: string;
}

/** Forme exacte des données produites par backend/pipeline.py (resultat.json). */
export type ResultatStatut = "correct" | "surveiller" | "erreur" | "na";

export interface BackendCommentaire {
  statut: ResultatStatut;
  titre: string;
  detail: string;
  fiable?: boolean;
}

export interface BackendTuile {
  cle: string;
  label: string;
  valeur: number;
  ref: number[] | null;
  statut: "ok" | "attention" | "erreur" | "neutre";
  fiable: boolean;
}

export interface BackendEtape {
  numero: number;
  nom: string;
  nom_en: string;
  image: number;
  temps: number;
  fin: number;
  duree: number;
  angles: Record<string, number>;
  tuiles: BackendTuile[];
  commentaires: BackendCommentaire[];
  mesures: Record<string, number | boolean>;
}

export interface BackendResultat {
  vue_auto?: string;
  orientation?: Record<string, number>;
  mesures?: Record<string, number | boolean>;
  fps?: number;
  duree?: number;
  images?: number;
  main?: string;
  coupe?: { debut: number | null; fin: number | null; auto: boolean };
  video_pauses?: { fichier: string; pause_s: number; temps?: number[]; duree?: number };
  pose_detectee?: number;
  diagnostic?: {
    alerte?: string | null;
    angles_douteux?: string[];
    [key: string]: unknown;
  };
  etapes?: BackendEtape[];
  calcul?: { chrono_s?: Record<string, number | string>; [key: string]: unknown };
}

export interface AnalyseBackend {
  sessionId: string;
  videoId: string;
  etat: string;
  etape?: string | undefined;
  progression?: number | undefined;
  erreur?: string | null;
  resultat: BackendResultat | null;
  resultatManuel: {
    status: AnalysisStatus;
    statut?: WorkflowStatus | undefined;
    etapes: EtapeResult[];
    coachNotes: string | null;
    updatedAt?: string | undefined;
    updatedBy?: string | undefined;
  } | null;
}

export interface Analysis {
  id: string;
  userId: string;
  /** Fiche joueur concernée quand la séance a été importée par un coach. */
  playerId?: string | null;
  title: string;
  heightCm: number | null;
  cameraView: CameraView;
  status: AnalysisStatus;
  videoName: string | null;
  videoSize: number;
  durationS: number;
  thumb: ThumbKey;
  etapes: EtapeResult[];
  score: number | null;
  /** Part des mesures fiables du pipeline, sur 100 ; null si aucune mesure. */
  fiabilite: number | null;
  workflowStatus: WorkflowStatus | null;
  coachNotes: string | null;
  createdAt: string;
  analysedAt: string | null;
  /** Présent quand l'analyse vient du pipeline Flask. */
  backend?: AnalyseBackend | null;
}

/** Fiche de l'effectif : distincte d'un compte, elle porte le coach référent. */
export interface RosterPlayer {
  id: string;
  fullName: string;
  email: string;
  userId: string | null;
  coachId: string | null;
  coachName: string | null;
  heightCm: number | null;
  hand: Hand;
  level: Level;
  club: string | null;
  notes: string | null;
  upcoming: Array<{ id: string; date: string; label: string; court?: string }>;
  createdAt: string;
  updatedAt: string;
  analyses: number;
  lastAnalysisAt: string | null;
  fiabilite: number | null;
  sessions?: SessionResume[];
}

/** Entrée de la boîte de réception des analyses du coach. */
export interface CoachInboxItem {
  id: string;
  sessionId: string;
  videoId: string;
  title: string;
  date: string;
  etat: string;
  videoName: string;
  playerId: string | null;
  playerName: string | null;
  fiabilite: number | null;
  score: number | null;
  statut: WorkflowStatus | null;
  coachNotes: string | null;
  label: string;
}

export interface CoachOverview {
  players: number;
  analyses: number;
  pending: number;
  fiabilite: number | null;
  inbox: number;
}

export interface SessionResume {
  id: string;
  nom: string;
  date: string;
  taille_cm: number | null;
  etat: string;
  thumb: string | null;
  mode: string;
  user_id: string | null;
  coach_id?: string | null;
  player_id?: string | null;
  player_name?: string | null;
  prive?: boolean;
  fiabilite?: number | null;
  poids?: number;
  resultat_manuel?: unknown | null;
  vues: Array<{ id: string; label: string; etat: string }>;
}

export type NotificationKind = "info" | "resultat" | "commentaire" | "compte";

export interface AppNotification {
  id: string;
  userId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  analysisId: string | null;
  read: boolean;
  createdAt: string;
}

export type ActivityAction =
  | "compte_cree"
  | "connexion"
  | "deconnexion"
  | "profil_modifie"
  | "analyse_envoyee"
  | "analyse_supprimee"
  | "analyse_en_analyse"
  | "analyse_en_attente"
  | "analyse_terminee"
  | "analyse_erreur"
  | "fichier_supprime"
  | "role_modifie"
  | "compte_suspendu"
  | "compte_reactive"
  | "compte_supprime"
  | "mot_de_passe_reinitialise"
  | "joueur_ajoute"
  | "joueur_modifie";

export interface Activity {
  id: string;
  userId: string;
  userName: string;
  actorId: string | null;
  action: ActivityAction;
  detail: string | null;
  createdAt: string;
}

export interface DemoState {
  version: 1;
  accounts: Account[];
  analyses: Analysis[];
  notifications: AppNotification[];
  activity: Activity[];
  sessionUserId: string | null;
}

export type Result = { ok: true; state: DemoState } | { ok: false; error: string };

export interface ResultInput {
  status: AnalysisStatus;
  statut?: WorkflowStatus;
  etapes: EtapeResult[];
  coachNotes: string | null;
}
