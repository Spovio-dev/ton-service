import { createFileRoute } from "@tanstack/react-router";
import { Bell, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/spovio/PageHeader";
import { NotificationItem } from "@/components/spovio/NotificationList";
import { EmptyState } from "@/components/spovio/EmptyState";
import { useDemo, useMe } from "@/lib/demo/store";
import { api } from "@/lib/api";

export const Route = createFileRoute("/_app/notifications")({
  head: () => ({
    meta: [
      { title: "Notifications — Spovio" },
      {
        name: "description",
        content: "Résultats, commentaires de l'entraîneur et infos de compte.",
      },
      { property: "og:title", content: "Notifications — Spovio" },
      { property: "og:description", content: "Résultats et commentaires de l'entraîneur." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NotificationsPage,
});

function NotificationsPage() {
  const me = useMe();
  const { state, refresh } = useDemo();
  const list = state.notifications
    .filter((n) => n.userId === me.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Notifications"
        actions={
          <Button
            variant="outline"
            onClick={async () => {
              await api.markNotificationsRead();
              await refresh();
            }}
          >
            <Check /> Tout marquer comme lu
          </Button>
        }
      />
      {list.length ? (
        <div className="grid gap-3">
          {list.map((n) => (
            <NotificationItem
              key={n.id}
              n={n}
              onRead={async (id) => {
                await api.markNotificationsRead([id]);
                await refresh();
              }}
            />
          ))}
        </div>
      ) : (
        <EmptyState icon={Bell} title="Aucune notification" />
      )}
    </div>
  );
}
