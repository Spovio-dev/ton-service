import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  Download,
  FileText,
  FileVideo,
  HardDrive,
  Image as ImageIcon,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { PageHeader } from "@/components/spovio/PageHeader";
import { api, apiMessage, type AdminFile } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/spovio";

export const Route = createFileRoute("/_app/admin/fichiers")({
  head: () => ({
    meta: [
      { title: "Gestion des fichiers — Spovio" },
      { name: "description", content: "Vidéos, images et bilans générés par le pipeline." },
    ],
  }),
  component: FichiersPage,
});

const QUOTA = 20 * 1024 * 1024 * 1024;

function FichiersPage() {
  const [files, setFiles] = useState<AdminFile[]>([]);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("tous");
  const [error, setError] = useState<string | null>(null);

  const charger = async () => {
    try {
      setFiles(await api.adminFiles());
      setError(null);
    } catch (err) {
      setError(apiMessage(err));
    }
  };

  useEffect(() => {
    void charger();
  }, []);

  const filtered = useMemo(
    () =>
      files.filter(
        (f) =>
          (!search ||
            f.name.toLowerCase().includes(search.toLowerCase()) ||
            (f.owner?.fullName ?? "").toLowerCase().includes(search.toLowerCase())) &&
          (type === "tous" || f.type === type),
      ),
    [files, search, type],
  );

  const total = files.reduce((sum, f) => sum + f.size, 0);
  const pourcent = Math.min(100, Math.round((total / QUOTA) * 100));

  const supprimer = async (f: AdminFile) => {
    try {
      await api.adminDeleteFile(f.sid, f.vid, f.name);
      await charger();
      toast.success("Fichier supprimé du backend.");
    } catch (err) {
      toast.error(apiMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Administration" title="Gestion des fichiers">
        Tous les fichiers générés par le pipeline Spovio, par séance et par vue.
      </PageHeader>

      {error ? (
        <p role="alert" className="panel bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <section className="panel p-5">
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="flex items-center gap-2 font-medium">
            <HardDrive className="size-4 text-court" aria-hidden="true" /> Stockage utilisé
          </span>
          <span className="tabular">
            {formatBytes(total)} / {formatBytes(QUOTA)}
          </span>
        </div>
        <div
          className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuenow={pourcent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-mint to-ball"
            style={{ width: `${pourcent}%` }}
          />
        </div>
      </section>

      <section className="panel overflow-hidden">
        <div className="flex flex-wrap gap-3 border-b p-4">
          <div className="relative min-w-56 flex-1">
            <Search
              className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              className="pl-9"
              placeholder="Rechercher un fichier ou un joueur"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Rechercher un fichier"
            />
          </div>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger className="w-44" aria-label="Filtrer par type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="tous">Tous les types</SelectItem>
              <SelectItem value="vidéo">Vidéos</SelectItem>
              <SelectItem value="image">Images</SelectItem>
              <SelectItem value="pdf">PDF</SelectItem>
              <SelectItem value="données">Données</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <ul className="divide-y md:hidden">
          {filtered.map((f) => {
            const Icon = f.type === "vidéo" ? FileVideo : f.type === "image" ? ImageIcon : FileText;
            return (
              <li key={`${f.sid}/${f.vid}/${f.name}`} className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Icon className="size-4 shrink-0 text-court" aria-hidden="true" />
                    <span className="truncate font-medium" title={f.name}>
                      {f.name}
                    </span>
                  </div>
                  <span className="shrink-0 text-xs text-muted-foreground tabular">
                    {formatBytes(f.size)}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {f.owner?.fullName ?? "Séance historique"} · {f.session} ({f.label}) ·{" "}
                  {formatDate(f.date, true)}
                </p>
                <div className="flex justify-end gap-2">
                  <Button asChild variant="outline" size="sm">
                    <a href={api.fileUrl(f.sid, f.vid, f.name, true)}>
                      <Download /> Télécharger
                    </a>
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="outline" size="sm">
                        <Trash2 /> Supprimer
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Supprimer « {f.name} » ?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Le fichier sera retiré du disque du backend. Cette action est définitive.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={() => void supprimer(f)}
                          className="bg-destructive text-destructive-foreground"
                        >
                          Supprimer
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-surface text-xs text-muted-foreground uppercase">
              <tr>
                <th className="px-4 py-3">Fichier</th>
                <th className="px-4 py-3">Propriétaire</th>
                <th className="px-4 py-3">Séance / vue</th>
                <th className="px-4 py-3">Taille</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((f) => {
                const Icon =
                  f.type === "vidéo" ? FileVideo : f.type === "image" ? ImageIcon : FileText;
                return (
                  <tr key={`${f.sid}/${f.vid}/${f.name}`}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Icon className="size-4 shrink-0 text-court" aria-hidden="true" />
                        <span className="max-w-64 truncate font-medium" title={f.name}>
                          {f.name}
                        </span>
                      </div>
                      <span className="text-xs text-muted-foreground">{f.type}</span>
                    </td>
                    <td className="px-4 py-3">{f.owner?.fullName ?? "Séance historique"}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {f.session}
                      <span className="block">{f.label}</span>
                    </td>
                    <td className="px-4 py-3 tabular">{formatBytes(f.size)}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {formatDate(f.date, true)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        <Button
                          asChild
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Télécharger ${f.name}`}
                        >
                          <a href={api.fileUrl(f.sid, f.vid, f.name, true)}>
                            <Download />
                          </a>
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Supprimer ${f.name}`}
                            >
                              <Trash2 />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Supprimer « {f.name} » ?</AlertDialogTitle>
                              <AlertDialogDescription>
                                Le fichier sera retiré du disque du backend. Cette action est
                                définitive.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Annuler</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => void supprimer(f)}
                                className="bg-destructive text-destructive-foreground"
                              >
                                Supprimer
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!filtered.length ? (
            <p className="p-8 text-center text-sm text-muted-foreground">
              Aucun fichier ne correspond à ces filtres.
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
