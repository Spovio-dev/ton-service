import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { AppShell } from "@/components/spovio/AppShell";
import { LogoMark } from "@/components/spovio/Logo";
import { useDemo } from "@/lib/demo/store";

// Demo session lives in this browser only, so the signed-in area renders client-side.
export const Route = createFileRoute("/_app")({
  ssr: false,
  component: AppLayout,
});

function AppLayout() {
  const { ready, me } = useDemo();
  const navigate = useNavigate();

  useEffect(() => {
    if (ready && !me) navigate({ to: "/connexion", replace: true });
  }, [ready, me, navigate]);

  if (!ready || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center" aria-busy="true">
        <LogoMark className="size-10 animate-bounce" />
      </div>
    );
  }
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
