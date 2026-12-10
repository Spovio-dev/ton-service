import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ScrollText } from "lucide-react";
import { PageHeader } from "@/components/spovio/PageHeader";
import { EmptyState } from "@/components/spovio/EmptyState";
import { api, apiMessage, type AdminOverview } from "@/lib/api";
import { formatDate } from "@/lib/spovio";

export const Route = createFileRoute("/_app/admin/journal")({
  head: () => ({
    meta: [
      { title: "Journal d'activité — Spovio" },
      { name: "description", content: "Toutes les actions enregistrées dans le backend." },
    ],
  }),
  component: JournalPage,
});

function JournalPage() {
  const [activity, setActivity] = useState<AdminOverview["activity"]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api
      .adminOverview()
      .then((d) => {
        setActivity(d.activity);
        setError(null);
      })
      .catch((err) => setError(apiMessage(err)));
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader eyebrow="Administration" title="Journal d'activité">
        Connexions, comptes créés, analyses envoyées et actions admin, datées et conservées dans le
        backend.
      </PageHeader>

      {error ? (
        <p role="alert" className="panel bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {activity.length ? (
        <section className="panel overflow-hidden">
          <ol className="divide-y">
            {activity.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm"
              >
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-full bg-surface text-court">
                    <ScrollText className="size-4" />
                  </span>
                  <div>
                    <p>
                      <strong className="font-medium">{a.userName}</strong> ·{" "}
                      {a.action.replace(/_/g, " ")}
                    </p>
                    {a.detail ? <p className="text-xs text-muted-foreground">{a.detail}</p> : null}
                  </div>
                </div>
                <span className="text-xs text-muted-foreground">
                  {formatDate(a.createdAt, true)}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ) : error ? null : (
        <EmptyState icon={ScrollText} title="Journal vide">
          Les premières actions apparaîtront ici.
        </EmptyState>
      )}
    </div>
  );
}
