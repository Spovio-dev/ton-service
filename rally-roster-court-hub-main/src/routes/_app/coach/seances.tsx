import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/spovio/PageHeader";
import { FileVideo, Info, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { useDemo, useMe } from "@/lib/demo/store";
import { api, apiMessage } from "@/lib/api";
import { HEIGHT_MAX, HEIGHT_MIN, validateHeight } from "@/lib/demo/rules";
import { CAMERA_LABEL, formatBytes, formatDuration } from "@/lib/spovio";
import type { CameraView } from "@/lib/demo/types";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  player: z.string().optional(),
});

export const Route = createFileRoute("/_app/coach/seances")({
  head: () => ({
    meta: [
      { title: "Séances filmées — Spovio" },
      {
        name: "description",
        content: "Importe plusieurs caméras d'une même séance pour un joueur de ton effectif.",
      },
    ],
  }),
  validateSearch: searchSchema,
  component: SeancesFilmees,
});

const MAX_SIZE = 500 * 1024 * 1024;

type VideoChoisie = {
  key: string;
  file: File;
  url: string;
  camera: CameraView;
  duration: number;
};

function SeancesFilmees() {
  const { player: playerParam } = Route.useSearch();
  const me = useMe();
  const navigate = useNavigate();
  const { refresh, setVideoUrl } = useDemo();
  const inputRef = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const [players, setPlayers] = useState<
    { id: string; fullName: string; heightCm: number | null }[]
  >([]);
  const [playerId, setPlayerId] = useState(playerParam ?? "");
  const [videos, setVideos] = useState<VideoChoisie[]>([]);
  const videosRef = useRef<VideoChoisie[]>([]);
  const [over, setOver] = useState(false);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [height, setHeight] = useState("");
  const [defaultCamera, setDefaultCamera] = useState<CameraView>("auto");
  const [autoCut, setAutoCut] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keepPreviews = useRef(false);

  useEffect(() => {
    void api
      .coachPlayers()
      .then((list) => {
        setPlayers(list.map((p) => ({ id: p.id, fullName: p.fullName, heightCm: p.heightCm })));
        const preselect = list.find((p) => p.id === playerParam);
        if (preselect)
          setHeight((current) =>
            current ? current : preselect.heightCm ? String(preselect.heightCm) : "",
          );
      })
      .catch((err) => setError(apiMessage(err)));
  }, [playerParam]);

  useEffect(() => {
    videosRef.current = videos;
  }, [videos]);

  // Les URL temporaires appartiennent à la page, sauf celles remises au store
  // après un import réussi (elles restent nécessaires sur la page d'analyse).
  useEffect(() => {
    return () => {
      if (keepPreviews.current) return;
      for (const v of videosRef.current) URL.revokeObjectURL(v.url);
    };
  }, []);

  const heightNum = height ? Number(height) : null;
  const heightErr = height ? validateHeight(heightNum) : null;

  const ajouter = (liste: FileList | File[]) => {
    const ajouts: VideoChoisie[] = [];
    let message: string | null = null;
    for (const file of Array.from(liste)) {
      if (!file.type.startsWith("video/")) {
        message = `« ${file.name} » n'est pas une vidéo (MP4, MOV ou WebM).`;
        continue;
      }
      if (file.size > MAX_SIZE) {
        message = `« ${file.name} » dépasse 500 Mo.`;
        continue;
      }
      ajouts.push({
        key: `cam-${sequence.current++}`,
        file,
        url: URL.createObjectURL(file),
        camera: defaultCamera,
        duration: 0,
      });
    }
    if (!ajouts.length) {
      if (message) setFileErr(message);
      return;
    }
    setFileErr(message);
    setVideos((prev) => [...prev, ...ajouts]);
    if (!title) setTitle(ajouts[0]!.file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    ajouter(e.dataTransfer.files);
  };

  const retirer = (key: string) => {
    setVideos((prev) => {
      const cible = prev.find((v) => v.key === key);
      if (cible) URL.revokeObjectURL(cible.url);
      return prev.filter((v) => v.key !== key);
    });
  };

  const changerCamera = (key: string, camera: CameraView) =>
    setVideos((prev) => prev.map((v) => (v.key === key ? { ...v, camera } : v)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!playerId) return setError("Choisis un joueur de ton effectif.");
    if (heightErr) return setError(heightErr);
    if (!videos.length) return setError("Ajoute au moins une vidéo de la séance.");
    setBusy(true);
    setError(null);
    try {
      const cree = await api.coachUploadAnalysis({
        files: videos.map(({ file, camera }) => ({ file, cameraView: camera })),
        title,
        playerId,
        heightCm: heightNum,
        autoCut,
      });
      keepPreviews.current = true;
      videos.forEach((v, i) => setVideoUrl(cree.ids[i] ?? cree.primary, v.url));
      await refresh();
      toast.success(
        `Séance privée importée (${videos.length} vue${videos.length > 1 ? "s" : ""}). L'analyse Spovio démarre automatiquement.`,
      );
      await navigate({ to: "/analyses/$id", params: { id: cree.primary } });
    } catch (err) {
      setError(apiMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const first = videos[0];

  return (
    <form onSubmit={submit} className="space-y-6" noValidate>
      <PageHeader eyebrow="Espace coach" title="Séances filmées">
        Bonjour {me.fullName.split(" ")[0]}. Ajoute plusieurs caméras pour la même séance : l'IA
        analyse chaque vue. Les vidéos restent privées : seuls toi, le joueur concerné et l'admin
        peuvent y accéder.
      </PageHeader>

      {error ? (
        <p role="alert" className="panel bg-danger-soft px-4 py-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="panel space-y-4 p-5">
          {!first ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={onDrop}
              className={cn(
                "flex min-h-[320px] flex-col items-center justify-center gap-4 rounded-3xl border-2 border-dashed p-8 text-center transition-colors",
                over
                  ? "border-court bg-mint-soft"
                  : fileErr
                    ? "border-destructive bg-danger-soft"
                    : "border-input bg-surface",
              )}
            >
              <span className="flex size-16 items-center justify-center rounded-full bg-mint-soft text-court">
                <UploadCloud className="size-7" aria-hidden="true" />
              </span>
              <div>
                <p className="font-display text-xl">
                  {over ? "Lâche les vidéos ici" : "Glisse les vidéos de la séance"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  MP4, MOV ou WebM · 500 Mo maximum par vidéo · plusieurs fichiers acceptés
                </p>
              </div>
              <Button type="button" variant="default" onClick={() => inputRef.current?.click()}>
                Choisir des vidéos
              </Button>
              {fileErr ? (
                <p role="alert" className="text-sm text-destructive">
                  {fileErr}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="overflow-hidden rounded-3xl bg-court-deep">
                <video
                  key={first.key}
                  src={first.url}
                  controls
                  preload="metadata"
                  className="aspect-video w-full"
                  onLoadedMetadata={(e) => {
                    const d = e.currentTarget.duration || 0;
                    setVideos((prev) =>
                      prev.map((v) => (v.key === first.key ? { ...v, duration: d } : v)),
                    );
                  }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Aperçu de la première caméra. La vue de chaque vidéo se règle ci-dessous.
              </p>
              <ul className="space-y-2">
                {videos.map((v, i) => (
                  <li key={v.key} className="flex items-center gap-3 rounded-2xl bg-surface p-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-ball text-ball-foreground">
                      <FileVideo className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        Caméra {i + 1} · {v.file.name}
                      </p>
                      <p className="text-xs text-muted-foreground tabular">
                        {formatBytes(v.file.size)} ·{" "}
                        {v.duration ? formatDuration(v.duration) : "lecture…"}
                      </p>
                      <Select
                        value={v.camera}
                        onValueChange={(value) => changerCamera(v.key, value as CameraView)}
                      >
                        <SelectTrigger
                          className="mt-2 h-8 w-fit text-xs"
                          aria-label={`Vue de la caméra ${i + 1}`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(CAMERA_LABEL) as CameraView[]).map((k) => (
                            <SelectItem key={k} value={k}>
                              {CAMERA_LABEL[k]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => retirer(v.key)}
                      aria-label={`Retirer la caméra ${i + 1}`}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
              <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
                Ajouter une autre caméra
              </Button>
              {fileErr ? (
                <p role="alert" className="text-sm text-destructive">
                  {fileErr}
                </p>
              ) : null}
            </div>
          )}
          <input
            ref={inputRef}
            type="file"
            accept="video/*"
            multiple
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              ajouter(e.target.files ?? []);
              e.target.value = "";
            }}
            aria-label="Fichiers vidéo de la séance"
          />
        </section>

        <section className="panel flex flex-col gap-5 p-5">
          <div className="space-y-2">
            <Label htmlFor="coach-player">Joueur concerné</Label>
            <Select value={playerId} onValueChange={setPlayerId}>
              <SelectTrigger id="coach-player">
                <SelectValue placeholder="Choisir un joueur" />
              </SelectTrigger>
              <SelectContent>
                {players.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.fullName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!players.length ? (
              <p className="text-xs text-muted-foreground">
                Ajoute d'abord un joueur dans « Mes joueurs ».
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <Label htmlFor="coach-title">Titre de la séance</Label>
            <Input
              id="coach-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Mahmoud — service 1"
              maxLength={120}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="coach-height">Taille du joueur (cm)</Label>
              <Input
                id="coach-height"
                inputMode="numeric"
                value={height}
                onChange={(e) => setHeight(e.target.value.replace(/\D/g, "").slice(0, 3))}
                placeholder={String(HEIGHT_MIN)}
                maxLength={3}
                aria-invalid={!!heightErr}
              />
              {heightErr ? <p className="text-xs text-destructive">{heightErr}</p> : null}
              <p className="text-xs text-muted-foreground">
                {HEIGHT_MIN}–{HEIGHT_MAX} cm · facultatif
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="coach-camera">Vue par défaut</Label>
              <Select
                value={defaultCamera}
                onValueChange={(v) => setDefaultCamera(v as CameraView)}
              >
                <SelectTrigger id="coach-camera">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(CAMERA_LABEL) as CameraView[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {CAMERA_LABEL[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Appliquée aux vidéos ajoutées ensuite, modifiable pour chaque caméra.
              </p>
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-2xl bg-surface p-3">
            <Checkbox
              checked={autoCut}
              onCheckedChange={(v) => setAutoCut(v === true)}
              aria-label="Découper automatiquement la vidéo"
              className="mt-0.5"
            />
            <span>
              <span className="block text-sm font-medium">Découpage automatique</span>
              <span className="block text-xs text-muted-foreground">
                Le pipeline isole le geste utile avant l'analyse des 8 étapes.
              </span>
            </span>
          </label>

          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Les mesures, statuts et scores /100 sont calculés par le pipeline. Le coach n'ajoute que
            ses remarques.
          </p>

          <Button type="submit" variant="clay" disabled={busy || !playerId || !videos.length}>
            {busy
              ? "Import en cours…"
              : `Importer la séance privée${videos.length > 1 ? ` (${videos.length} vues)` : ""}`}
          </Button>
        </section>
      </div>
    </form>
  );
}
