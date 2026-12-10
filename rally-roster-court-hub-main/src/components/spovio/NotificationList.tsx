import { Link } from "@tanstack/react-router";
import { Bell, CheckCircle2, MessageSquareText, UserRound } from "lucide-react";
import type { AppNotification } from "@/lib/demo/types";
import { timeAgo } from "@/lib/spovio";
import { cn } from "@/lib/utils";

const KIND = {
  resultat: { icon: CheckCircle2, label: "Résultat", tone: "bg-success-soft text-success" },
  commentaire: {
    icon: MessageSquareText,
    label: "Commentaire",
    tone: "bg-clay-soft text-clay-foreground",
  },
  info: { icon: Bell, label: "Info", tone: "bg-mint-soft text-court" },
  compte: { icon: UserRound, label: "Compte", tone: "bg-secondary text-secondary-foreground" },
} as const;

export function NotificationItem({
  n,
  onRead,
}: {
  n: AppNotification;
  onRead?: (id: string) => void;
}) {
  const k = KIND[n.kind];
  const Icon = k.icon;
  const body = (
    <>
      <span
        className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", k.tone)}
      >
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className={cn("text-sm leading-snug", !n.read && "font-semibold")}>{n.title}</span>
          {!n.read ? (
            <span className="mt-1.5 size-2 shrink-0 rounded-full bg-clay" aria-label="Non lue" />
          ) : null}
        </span>
        <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{n.body}</span>
        <span className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>{k.label}</span>
          <span>{timeAgo(n.createdAt)}</span>
        </span>
      </span>
    </>
  );
  const cls =
    "flex gap-3 rounded-2xl bg-card p-3 shadow-soft transition-shadow hover:shadow-lift text-left w-full";
  if (n.analysisId) {
    return (
      <Link
        to="/analyses/$id"
        params={{ id: n.analysisId }}
        className={cls}
        onClick={() => onRead?.(n.id)}
      >
        {body}
      </Link>
    );
  }
  return (
    <button type="button" className={cls} onClick={() => onRead?.(n.id)}>
      {body}
    </button>
  );
}
