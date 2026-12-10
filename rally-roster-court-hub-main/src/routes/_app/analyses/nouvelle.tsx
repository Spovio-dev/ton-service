import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { ChevronDown, FileVideo, Info, Trash2, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { PageHeader } from "@/components/spovio/PageHeader";
import { useDemo, useMe } from "@/lib/demo/store";
import { api, apiMessage } from "@/lib/api";
import { HEIGHT_MAX, HEIGHT_MIN, validateHeight } from "@/lib/demo/rules";
import { CAMERA_LABEL, ETAPES, formatBytes, formatDuration } from "@/lib/spovio";
import type { CameraView } from "@/lib/demo/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/analyses/nouvelle")({
  head: () => ({
    meta: [
      { title: "Nouvelle analyse — Spovio" },
      {
        name: "description",
        content: "Envoie ton service pour une analyse en 8 étapes.",
      },
      { property: "og:title", content: "Nouvelle analyse — Spovio" },
      {
        property: "og:description",
        content: "Envoie la vidéo de ton service pour une analyse en 8 étapes.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NewAnalysis,
});

const MAX_SIZE = 500 * 1024 * 1024;

type VideoChoisie = {
  key: string;
  file: File;
  url: string;
  camera: CameraView;
  duration: number;
};

function NewAnalysis() {
  const me = useMe();
  const { refresh, setVideoUrl } = useDemo();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const videosRef = useRef<VideoChoisie[]>([]);
  const [videos, setVideos] = useState<VideoChoisie[]>([]);
  const [over, setOver] = useState(false);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [height, setHeight] = useState(me.heightCm ? String(me.heightCm) : "");
  const [defaultCamera, setDefaultCamera] = useState<CameraView>("auto");
  const [autoCut, setAutoCut] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keepPreviews = useRef(false);

  useEffect(() => {
    videosRef.current = videos;
  }, [videos]);

  // Les aperçus restent locaux à cette page, sauf après un envoi réussi où ils
  // sont remis au store pour la page d'analyse.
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
        key: `video-${sequence.current++}`,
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
    if (heightErr) return setError(heightErr);
    if (!videos.length) return setError("Ajoute au moins une vidéo de service.");
    setBusy(true);
    setError(null);
    try {
      const cree = await api.uploadAnalysis({
        files: videos.map(({ file, camera }) => ({ file, cameraView: camera })),
        title,
        heightCm: heightNum,
        autoCut,
      });
      keepPreviews.current = true;
      videos.forEach((v, i) => setVideoUrl(cree.ids[i] ?? cree.primary, v.url));
      await refresh();
      toast.success(
        `Séance envoyée (${videos.length} vue${videos.length > 1 ? "s" : ""}). L'analyse Spovio démarre automatiquement.`,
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
      <PageHeader eyebrow="Nouvelle analyse" title="Envoie ton service">
        Une vidéo de 5 à 15 secondes, joueur entier dans le cadre. Tu peux ajouter plusieurs caméras
        de la même séance : l'IA analyse chaque vue. Compte deux à cinq minutes d'analyse par
        l'entraîneur.
      </PageHeader>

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
              <span
                className={cn(
                  "flex size-16 items-center justify-center rounded-full",
                  over ? "bg-court text-ball" : "bg-mint-soft text-court",
                )}
              >
                <UploadCloud className="size-7" aria-hidden="true" />
              </span>
              <div>
                <p className="font-display text-xl">
                  {over ? "Lâche les vidéos ici" : "Glisse tes vidéos de service"}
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
                Aperçu de la première vidéo. La vue de chaque vidéo se règle ci-dessous.
              </p>
              <ul className="space-y-2">
                {videos.map((v, i) => (
                  <li key={v.key} className="flex items-center gap-3 rounded-2xl bg-surface p-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-ball text-ball-foreground">
                      <FileVideo className="size-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        Vidéo {i + 1} · {v.file.name}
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
                          aria-label={`Vue de la vidéo ${i + 1}`}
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
                      aria-label={`Retirer la vidéo ${i + 1}`}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
              <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
                Ajouter une autre vidéo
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
            <Label htmlFor="title">Titre de la séance</Label>
            <Input
              id="title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Mahmoud — service 1"
              maxLength={120}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="height">Taille du joueur (cm)</Label>
              <Input
                id="height"
                inputMode="numeric"
                value={height}
                onChange={(e) => setHeight(e.target.value.replace(/\D/g, "").slice(0, 3))}
                aria-invalid={!!heightErr}
                aria-describedby="height-help"
                placeholder="178"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="camera">Vue par défaut</Label>
              <Select
                value={defaultCamera}
                onValueChange={(v) => setDefaultCamera(v as CameraView)}
              >
                <SelectTrigger id="camera">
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
                Appliquée aux vidéos ajoutées ensuite, modifiable pour chaque vidéo.
              </p>
            </div>
          </div>
          <p
            id="height-help"
            className={cn(
              "-mt-2 flex gap-2 text-xs",
              heightErr ? "text-destructive" : "text-muted-foreground",
            )}
          >
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {heightErr ??
              `Entre ${HEIGHT_MIN} et ${HEIGHT_MAX} cm : utile pour convertir les pixels en mètres. Sans elle, seuls angles et durées sont exploitables.`}
          </p>

          <Collapsible className="rounded-2xl bg-surface">
            <CollapsibleTrigger className="group flex w-full items-center justify-between rounded-2xl px-4 py-3 text-sm font-medium">
              Options avancées
              <ChevronDown
                className="size-4 transition-transform group-data-[state=open]:rotate-180"
                aria-hidden="true"
              />
            </CollapsibleTrigger>
            <CollapsibleContent className="px-4 pb-4">
              <label className="flex items-start gap-3 text-sm">
                <Checkbox
                  checked={autoCut}
                  onCheckedChange={(v) => setAutoCut(v === true)}
                  className="mt-0.5"
                />
                <span>
                  Couper automatiquement avant et après le service
                  <span className="block text-xs text-muted-foreground">
                    Garde seulement le geste, du départ à la réception.
                  </span>
                </span>
              </label>
            </CollapsibleContent>
          </Collapsible>

          <div className="rounded-2xl border border-dashed p-4">
            <p className="text-xs font-medium text-muted-foreground">Ce qui sera analysé</p>
            <ol className="mt-2 flex flex-wrap gap-1.5">
              {ETAPES.map((e) => (
                <li
                  key={e.n}
                  className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2 py-1 text-xs"
                >
                  <span className="size-2 rounded-full" style={{ background: e.color }} />
                  {e.nom}
                </li>
              ))}
            </ol>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-destructive"
            >
              {error}
            </p>
          ) : null}
          <Button
            type="submit"
            variant="clay"
            size="lg"
            className="mt-auto"
            disabled={!videos.length || !!heightErr || busy}
          >
            <UploadCloud />{" "}
            {busy
              ? "Envoi en cours…"
              : `Envoyer pour analyse${videos.length > 1 ? ` (${videos.length} vues)` : ""}`}
          </Button>
        </section>
      </div>
    </form>
  );
}
