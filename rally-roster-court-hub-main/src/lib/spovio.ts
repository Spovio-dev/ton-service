import type {
  AnalysisStatus,
  CameraView,
  Level,
  Role,
  ThumbKey,
  WorkflowStatus,
} from "@/lib/demo/types";
import thumbTrophy from "@/assets/serve-trophy.jpg";
import thumbImpact from "@/assets/serve-impact.jpg";
import thumbFinish from "@/assets/serve-finish.jpg";

/**
 * The 8 serve stages. Order and color index are fixed (e1..e8).
 * `backend` maps each design label to the pipeline's stage name in resultat.json.
 */
export const ETAPES = [
  {
    n: 1,
    nom: "Départ",
    backend: "Départ",
    aide: "Appuis, équilibre et position de départ",
    color: "var(--e1)",
  },
  {
    n: 2,
    nom: "Lancer",
    backend: "Lâcher de balle",
    aide: "Lancer de balle et bras libre",
    color: "var(--e2)",
  },
  {
    n: 3,
    nom: "Armé",
    backend: "Chargement",
    aide: "Raquette armée, épaules en rotation",
    color: "var(--e3)",
  },
  {
    n: 4,
    nom: "Boucle",
    backend: "Armé",
    aide: "Raquette dans le dos, flexion des jambes",
    color: "var(--e4)",
  },
  {
    n: 5,
    nom: "Accélération",
    backend: "Accélération",
    aide: "Poussée des jambes, montée vers la balle",
    color: "var(--e5)",
  },
  {
    n: 6,
    nom: "Impact",
    backend: "Contact",
    aide: "Contact bras tendu, au plus haut",
    color: "var(--e6)",
  },
  {
    n: 7,
    nom: "Décélération",
    backend: "Décélération",
    aide: "Pronation et ralentissement du bras",
    color: "var(--e7)",
  },
  {
    n: 8,
    nom: "Fin",
    backend: "Finition / Réception",
    aide: "Réception et replacement",
    color: "var(--e8)",
  },
] as const;

export const STATUS_LABEL: Record<AnalysisStatus, string> = {
  en_attente: "En attente",
  en_analyse: "En analyse",
  terminee: "Terminée",
  erreur: "Inexploitable",
};

export const STATUS_VARIANT: Record<
  AnalysisStatus,
  "warning" | "mint" | "success" | "destructive"
> = {
  en_attente: "warning",
  en_analyse: "mint",
  terminee: "success",
  erreur: "destructive",
};

export const WORKFLOW_LABEL: Record<WorkflowStatus, string> = {
  brouillon: "Brouillon",
  terminee: "Terminée",
  validee: "Validée",
  a_revoir: "À revoir",
};

/** « Membre » est le nom affiché du rôle joueur ; le coach est attribué par l'admin. */
export const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  coach: "Coach",
  player: "Membre",
};

export const CAMERA_LABEL: Record<CameraView, string> = {
  auto: "Caméra détectée",
  face: "De face",
  profil: "De profil",
  dos: "De dos",
};

export const LEVEL_LABEL: Record<Level, string> = {
  debutant: "Débutant",
  loisir: "Loisir",
  competition: "Compétition",
  pro: "Pro",
};

export const THUMBS: Record<ThumbKey, string> = {
  trophy: thumbTrophy,
  impact: thumbImpact,
  finish: thumbFinish,
};

export function formatBytes(bytes: number): string {
  if (!bytes) return "—";
  const units = ["o", "Ko", "Mo", "Go"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString("fr-FR", { maximumFractionDigits: v < 10 ? 1 : 0 })} ${units[i]}`;
}

export function formatDuration(s: number): string {
  if (!s) return "—";
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return m ? `${m} min ${r.toString().padStart(2, "0")}` : `${r} s`;
}

export function formatDate(iso: string, withTime = false): string {
  const d = new Date(iso);
  return d.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

export function timeAgo(iso: string, now = new Date()): string {
  const diff = Math.max(0, now.getTime() - new Date(iso).getTime());
  const min = Math.round(diff / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `il y a ${d} j`;
  return formatDate(iso);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function scoreTone(score: number | null): "success" | "warning" | "destructive" | "outline" {
  if (score == null) return "outline";
  if (score >= 75) return "success";
  if (score >= 55) return "warning";
  return "destructive";
}

/** Badge de fiabilité des mesures du pipeline, sur 100. */
export function fiabiliteTone(
  value: number | null,
): "success" | "warning" | "destructive" | "outline" {
  return scoreTone(value);
}
