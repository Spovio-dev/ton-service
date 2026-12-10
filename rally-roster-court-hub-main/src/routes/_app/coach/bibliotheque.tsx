import { createFileRoute, Link } from "@tanstack/react-router";
import { Download, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/spovio/PageHeader";
import { EmptyState } from "@/components/spovio/EmptyState";
import { FiabiliteBadge } from "@/components/spovio/coach";
import { useDemo } from "@/lib/demo/store";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/spovio";

export const Route = createFileRoute("/_app/coach/bibliotheque")({
  head: () => ({
    meta: [{ title: "Bibliothèque vidéo — Spovio" }],
  }),
  component: Bibliotheque,
});

function Bibliotheque() {
  const { state } = useDemo();
  const videos = state.analyses
    .filter((a) => a.backend)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Espace coach" title="Bibliothèque vidéo">
        Fichiers privés de tes analyses : vidéo source, vidéo annotée, courbes et bilan PDF.
      </PageHeader>

      {videos.length ? (
        <>
          <ul className="space-y-3 md:hidden">
            {videos.map((a) => {
              const b = a.backend!;
              const fichiers = [
                { label: "Source", name: a.videoName },
                { label: "Annotée", name: "service_annote.mp4" },
                { label: "Courbes", name: "courbes.png" },
                { label: "Bilan PDF", name: api.bilanUrl(b.sessionId, b.videoId, true) },
              ].filter((f): f is { label: string; name: string } => Boolean(f.name));
              return (
                <li key={a.id} className="panel space-y-3 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to="/analyses/$id"
                        params={{ id: a.id }}
                        className="block truncate font-medium hover:underline"
                      >
                        {a.title}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {formatDate(a.createdAt)} · {b.sessionId} / {b.videoId}
                      </p>
                    </div>
                    <FiabiliteBadge value={a.fiabilite} compact />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {fichiers.map((f) => (
                      <Button key={f.label} asChild variant="outline" size="sm">
                        <a
                          href={
                            f.name.startsWith("/api/")
                              ? f.name
                              : api.fileUrl(b.sessionId, b.videoId, f.name, true)
                          }
                        >
                          <Download /> {f.label}
                        </a>
                      </Button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
          <section className="panel hidden overflow-x-auto md:block">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="bg-surface text-xs text-muted-foreground uppercase">
                <tr>
                  <th className="px-4 py-3">Séance</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Fiabilité</th>
                  <th className="px-4 py-3 text-right">Fichiers</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {videos.map((a) => {
                  const b = a.backend!;
                  const fichiers = [
                    { label: "Source", name: a.videoName },
                    { label: "Annotée", name: "service_annote.mp4" },
                    { label: "Courbes", name: "courbes.png" },
                    {
                      label: "Bilan PDF",
                      name: api.bilanUrl(b.sessionId, b.videoId, true),
                    },
                  ].filter((f) => !!f.name);
                  return (
                    <tr key={a.id}>
                      <td className="px-4 py-3">
                        <Link
                          to="/analyses/$id"
                          params={{ id: a.id }}
                          className="font-medium hover:underline"
                        >
                          {a.title}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {b.sessionId} / {b.videoId}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {formatDate(a.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <FiabiliteBadge value={a.fiabilite} compact />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {fichiers
                            .filter((f): f is { label: string; name: string } => Boolean(f.name))
                            .map((f) => (
                              <Button key={f.label} asChild variant="outline" size="sm">
                                <a
                                  href={
                                    f.name.startsWith("/api/")
                                      ? f.name
                                      : api.fileUrl(b.sessionId, b.videoId, f.name, true)
                                  }
                                >
                                  <Download /> {f.label}
                                </a>
                              </Button>
                            ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        </>
      ) : (
        <EmptyState icon={FolderOpen} title="Bibliothèque vide">
          Importe une séance filmée pour alimenter la bibliothèque.
        </EmptyState>
      )}
    </div>
  );
}
