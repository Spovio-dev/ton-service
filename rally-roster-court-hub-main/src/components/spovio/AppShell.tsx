import { Link, useNavigate, useRouterState, type LinkProps } from "@tanstack/react-router";
import {
  Bell,
  CalendarDays,
  Clapperboard,
  FileBarChart,
  FolderOpen,
  GitCompare,
  History,
  LayoutGrid,
  ScrollText,
  LogOut,
  Menu,
  Plus,
  ShieldCheck,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import type { Role } from "@/lib/demo/types";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useDemo, useMe } from "@/lib/demo/store";
import { api, apiMessage } from "@/lib/api";
import { ROLE_LABEL } from "@/lib/spovio";
import { toast } from "sonner";
import { LogoMark } from "./Logo";
import { UserAvatar } from "./UserAvatar";
import { cn } from "@/lib/utils";

type NavItem = {
  to: NonNullable<LinkProps["to"]>;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
};

const PLAYER_NAV: NavItem[] = [
  { to: "/tableau-de-bord", label: "Tableau de bord", icon: LayoutGrid },
  { to: "/analyses", label: "Mes analyses", icon: Clapperboard, exact: true },
  { to: "/analyses/nouvelle", label: "Nouvelle analyse", icon: Plus },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/profil", label: "Mon profil", icon: UserRound },
];

const COACH_NAV: NavItem[] = [
  { to: "/coach", label: "Tableau de bord", icon: LayoutGrid, exact: true },
  { to: "/coach/joueurs", label: "Mes joueurs", icon: Users, exact: true },
  { to: "/coach/videos", label: "Vidéos analysées", icon: Clapperboard },
  { to: "/coach/bibliotheque", label: "Bibliothèque vidéo", icon: FolderOpen },
  { to: "/coach/rapports", label: "Rapports de performance", icon: FileBarChart },
  { to: "/coach/seances", label: "Séances filmées", icon: CalendarDays },
  { to: "/coach/comparer", label: "Comparer", icon: GitCompare },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/profil", label: "Mon profil", icon: UserRound },
];

const ADMIN_NAV: NavItem[] = [
  { to: "/admin", label: "Vue d'ensemble", icon: ShieldCheck, exact: true },
  { to: "/admin/comptes", label: "Comptes", icon: Users },
  { to: "/admin/fichiers", label: "Fichiers", icon: FolderOpen },
  { to: "/admin/historique", label: "Historique joueurs", icon: History },
  { to: "/admin/journal", label: "Journal d'activité", icon: ScrollText },
  { to: "/analyses", label: "Toutes les analyses", icon: Clapperboard, exact: true },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/profil", label: "Mon profil", icon: UserRound },
];

function isActive(path: string, item: NavItem) {
  return item.exact
    ? path === item.to || path === `${item.to}/`
    : path === item.to || path.startsWith(`${item.to}/`);
}

function roleLabel(role: string): string {
  return ROLE_LABEL[role as Role] ?? "Membre";
}

export function AppShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const { refresh, isAdmin, isCoach, state } = useDemo();
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const nav = isAdmin ? ADMIN_NAV : isCoach ? COACH_NAV : PLAYER_NAV;
  const [menuOpen, setMenuOpen] = useState(false);
  const home = isAdmin ? "/admin" : isCoach ? "/coach" : "/tableau-de-bord";
  const unread = state.notifications.filter((n) => n.userId === me.id && !n.read).length;

  const logout = async () => {
    try {
      await api.logout();
    } catch (error) {
      toast.error(apiMessage(error));
    } finally {
      await refresh();
      navigate({ to: "/connexion", replace: true });
    }
  };

  return (
    <TooltipProvider delayDuration={150}>
      <div className="mx-auto flex min-h-screen max-w-[1520px] gap-5 p-3 lg:p-5">
        {/* Desktop rail — seulement à partir de 1024 px */}
        <aside className="sticky top-5 hidden h-[calc(100vh-2.5rem)] w-[76px] shrink-0 flex-col items-center rounded-[2.5rem] bg-sidebar py-6 text-sidebar-foreground shadow-lift lg:flex">
          <Link to={home} aria-label="Accueil Spovio">
            <LogoMark className="size-9" />
          </Link>
          <nav
            aria-label="Navigation principale"
            className="mt-8 flex flex-1 flex-col items-center gap-2"
          >
            {nav.map((item) => {
              const active = isActive(path, item);
              const Icon = item.icon;
              return (
                <Tooltip key={item.to + item.label}>
                  <TooltipTrigger asChild>
                    <Link
                      to={item.to}
                      aria-label={item.label}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex size-12 items-center justify-center rounded-full transition-colors",
                        active
                          ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-glow"
                          : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                      )}
                    >
                      <Icon className="size-5" aria-hidden="true" />
                      {item.to === "/notifications" && unread > 0 ? (
                        <span className="absolute top-2 right-2 size-2.5 rounded-full bg-clay ring-2 ring-sidebar" />
                      ) : null}
                    </Link>
                  </TooltipTrigger>
                  <TooltipContent side="right">{item.label}</TooltipContent>
                </Tooltip>
              );
            })}
          </nav>
          <div className="flex flex-col items-center gap-3 border-t border-sidebar-border pt-4">
            <Tooltip>
              <TooltipTrigger asChild>
                <Link to="/profil" aria-label={`Profil de ${me.fullName}`}>
                  <UserAvatar name={me.fullName} size="sm" className="[&>span]:ring-sidebar" />
                </Link>
              </TooltipTrigger>
              <TooltipContent side="right">
                {me.fullName} · {roleLabel(me.role)}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={logout}
                  aria-label="Se déconnecter"
                  className="flex size-11 items-center justify-center rounded-full hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <LogOut className="size-5" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">Se déconnecter</TooltipContent>
            </Tooltip>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-5">
          {/* Mobile/tablette : en-tête compact + tiroir complet + barre inférieure 1 ligne */}
          <div className="sticky top-3 z-30 flex items-center gap-2 rounded-full bg-sidebar px-3 py-2 text-sidebar-foreground shadow-lift lg:hidden">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <button
                  type="button"
                  aria-label="Ouvrir le menu"
                  className="flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <Menu className="size-5" aria-hidden="true" />
                </button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="flex w-[280px] flex-col bg-sidebar p-5 text-sidebar-foreground sm:w-[320px]"
              >
                <SheetHeader className="flex-row items-center gap-3 space-y-0 border-b border-sidebar-border pb-4 text-left">
                  <LogoMark className="size-8 shrink-0" />
                  <div className="min-w-0">
                    <SheetTitle className="text-base text-sidebar-foreground">Spovio</SheetTitle>
                    <p className="truncate text-xs text-sidebar-foreground/70">
                      {roleLabel(me.role)} · {me.fullName}
                    </p>
                  </div>
                </SheetHeader>
                <nav
                  aria-label="Menu complet"
                  className="mt-4 flex flex-1 flex-col gap-1 overflow-y-auto"
                >
                  {nav.map((item) => {
                    const active = isActive(path, item);
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.to + item.label}
                        to={item.to}
                        onClick={() => setMenuOpen(false)}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm transition-colors",
                          active
                            ? "bg-sidebar-primary font-medium text-sidebar-primary-foreground shadow-glow"
                            : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                        )}
                      >
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1 truncate">{item.label}</span>
                        {item.to === "/notifications" && unread > 0 ? (
                          <span className="rounded-full bg-clay px-2 py-0.5 text-[10px] font-semibold text-white">
                            {unread}
                          </span>
                        ) : null}
                      </Link>
                    );
                  })}
                </nav>
                <div className="border-t border-sidebar-border pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void logout();
                    }}
                    className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  >
                    <LogOut className="size-4 shrink-0" aria-hidden="true" />
                    <span>Se déconnecter</span>
                  </button>
                </div>
              </SheetContent>
            </Sheet>
            <Link to={home} aria-label="Accueil Spovio" className="shrink-0">
              <LogoMark />
            </Link>
            <span className="min-w-0 flex-1 truncate text-center text-xs font-medium">
              {roleLabel(me.role)} · {me.fullName}
            </span>
            <Link
              to="/notifications"
              aria-label="Notifications"
              className="relative flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
              <Bell className="size-4" aria-hidden="true" />
              {unread > 0 ? (
                <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-clay ring-2 ring-sidebar" />
              ) : null}
            </Link>
            <Link to="/profil" aria-label={`Profil de ${me.fullName}`} className="shrink-0">
              <UserAvatar name={me.fullName} size="sm" />
            </Link>
          </div>

          <main className="min-w-0 flex-1 animate-rise">{children}</main>
        </div>
      </div>
    </TooltipProvider>
  );
}
