import { AlertTriangle, CheckCircle2, Clock3, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { STATUS_LABEL, STATUS_VARIANT } from "@/lib/spovio";
import type { AnalysisStatus } from "@/lib/demo/types";

const ICON = {
  en_attente: Clock3,
  en_analyse: Loader2,
  terminee: CheckCircle2,
  erreur: AlertTriangle,
} as const;

export function StatusBadge({ status }: { status: AnalysisStatus }) {
  const Icon = ICON[status];
  return (
    <Badge variant={STATUS_VARIANT[status]}>
      <Icon aria-hidden="true" className={status === "en_analyse" ? "animate-spin" : undefined} />
      {STATUS_LABEL[status]}
    </Badge>
  );
}
