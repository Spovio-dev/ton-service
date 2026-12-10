import { useCallback } from "react";
import { useDemo, useMe } from "./store";
import type { Analysis } from "./types";

/**
 * Fiche d'effectif du compte joueur. Une séance importée par un coach porte le
 * `player_id` de cette fiche et le `user_id` du coach : sans ce rattachement, le
 * joueur ne verrait ni ses résultats IA ni les remarques de son entraîneur.
 */
export function useFicheJoueur(): string | null {
  const me = useMe();
  const { roster } = useDemo();
  return roster.find((p) => p.userId === me.id || p.email === me.email)?.id ?? null;
}

export function useEstMonAnalyse(): (a: Analysis) => boolean {
  const me = useMe();
  const ficheId = useFicheJoueur();
  return useCallback(
    (a: Analysis) => a.userId === me.id || (ficheId != null && a.playerId === ficheId),
    [me.id, ficheId],
  );
}
