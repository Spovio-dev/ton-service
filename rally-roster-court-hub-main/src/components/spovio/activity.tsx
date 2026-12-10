import {
  AlertTriangle,
  CheckCircle2,
  FileX2,
  KeyRound,
  LogIn,
  LogOut,
  PauseCircle,
  PlayCircle,
  Shield,
  Trash2,
  Upload,
  UserPen,
  UserPlus,
  UserX,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import type { ActivityAction } from "@/lib/demo/types";

export const ACTIVITY: Record<ActivityAction, { label: string; icon: LucideIcon; tone: string }> = {
  compte_cree: { label: "Compte créé", icon: UserPlus, tone: "bg-mint-soft text-court" },
  connexion: { label: "Connexion", icon: LogIn, tone: "bg-secondary text-secondary-foreground" },
  deconnexion: { label: "Déconnexion", icon: LogOut, tone: "bg-muted text-muted-foreground" },
  profil_modifie: {
    label: "Profil modifié",
    icon: UserPen,
    tone: "bg-secondary text-secondary-foreground",
  },
  analyse_envoyee: { label: "Vidéo envoyée", icon: Upload, tone: "bg-ball text-ball-foreground" },
  analyse_supprimee: {
    label: "Analyse supprimée",
    icon: Trash2,
    tone: "bg-danger-soft text-destructive",
  },
  analyse_en_analyse: {
    label: "Analyse commencée",
    icon: Loader2,
    tone: "bg-mint-soft text-court",
  },
  analyse_en_attente: {
    label: "Remise en attente",
    icon: PauseCircle,
    tone: "bg-warning-soft text-clay-foreground",
  },
  analyse_terminee: {
    label: "Résultat publié",
    icon: CheckCircle2,
    tone: "bg-success-soft text-success",
  },
  analyse_erreur: {
    label: "Vidéo inexploitable",
    icon: AlertTriangle,
    tone: "bg-danger-soft text-destructive",
  },
  fichier_supprime: {
    label: "Fichier supprimé",
    icon: FileX2,
    tone: "bg-danger-soft text-destructive",
  },
  role_modifie: { label: "Rôle modifié", icon: Shield, tone: "bg-court text-court-foreground" },
  compte_suspendu: {
    label: "Compte suspendu",
    icon: PauseCircle,
    tone: "bg-warning-soft text-clay-foreground",
  },
  compte_reactive: {
    label: "Compte réactivé",
    icon: PlayCircle,
    tone: "bg-success-soft text-success",
  },
  compte_supprime: {
    label: "Compte supprimé",
    icon: UserX,
    tone: "bg-danger-soft text-destructive",
  },
  mot_de_passe_reinitialise: {
    label: "Mot de passe réinitialisé",
    icon: KeyRound,
    tone: "bg-secondary text-secondary-foreground",
  },
  joueur_ajoute: {
    label: "Joueur ajouté",
    icon: UserPlus,
    tone: "bg-mint-soft text-court",
  },
  joueur_modifie: {
    label: "Joueur modifié",
    icon: UserPen,
    tone: "bg-secondary text-secondary-foreground",
  },
};
