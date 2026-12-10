import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api, getToken } from "@/lib/api";
import type { Account, DemoState, RosterPlayer } from "./types";

interface AppContextValue {
  ready: boolean;
  state: DemoState;
  me: Account | null;
  isAdmin: boolean;
  isCoach: boolean;
  /** Effectif complet (fiches), y compris pour un Membre sans espace coach. */
  roster: RosterPlayer[];
  /** False quand le backend Flask n'est pas joignable. */
  backendOnline: boolean;
  /** Recharge comptes, analyses et notifications depuis Flask. */
  refresh: () => Promise<void>;
  /** Aperçus locaux des vidéos choisies dans cet onglet. */
  videoUrls: Record<string, string>;
  setVideoUrl: (analysisId: string, url: string | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const EMPTY: DemoState = {
  version: 1,
  accounts: [],
  analyses: [],
  notifications: [],
  activity: [],
  sessionUserId: null,
};

export function DemoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoState>(EMPTY);
  const [ready, setReady] = useState(false);
  const [backendOnline, setBackendOnline] = useState(false);
  const [roster, setRoster] = useState<RosterPlayer[]>([]);
  const [videoUrls, setVideoUrls] = useState<Record<string, string>>({});

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setState(EMPTY);
      setRoster([]);
      setBackendOnline(false);
      setReady(true);
      return;
    }
    try {
      const [me, accounts, analyses, notifications, fiches] = await Promise.all([
        api.me(),
        api.team(),
        api.listAnalyses(),
        api.listNotifications(),
        api.teamRoster(),
      ]);
      setRoster(fiches);
      setState((prev) => ({
        ...EMPTY,
        accounts,
        analyses,
        notifications,
        activity: prev.activity,
        sessionUserId: me.id,
      }));
      setBackendOnline(true);
    } catch {
      // Le token reste en place : on affiche un état hors ligne explicite.
      setBackendOnline(false);
      setState((prev) => ({ ...prev, sessionUserId: null }));
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setVideoUrl = useCallback((analysisId: string, url: string | null) => {
    setVideoUrls((prev) => {
      const old = prev[analysisId];
      if (old && old !== url) URL.revokeObjectURL(old);
      const next = { ...prev };
      if (url) next[analysisId] = url;
      else delete next[analysisId];
      return next;
    });
  }, []);

  const value = useMemo<AppContextValue>(() => {
    const me = state.accounts.find((a) => a.id === state.sessionUserId) ?? null;
    return {
      ready,
      state,
      me,
      isAdmin: me?.role === "admin",
      isCoach: me?.role === "coach",
      roster,
      backendOnline,
      refresh,
      videoUrls,
      setVideoUrl,
    };
  }, [ready, state, backendOnline, roster, refresh, videoUrls, setVideoUrl]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useDemo(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useDemo must be used inside <DemoProvider>");
  return ctx;
}

/** Signed-in account; only call under the _app layout, which guarantees a session. */
export function useMe(): Account {
  const { me } = useDemo();
  if (!me) throw new Error("No active session");
  return me;
}
