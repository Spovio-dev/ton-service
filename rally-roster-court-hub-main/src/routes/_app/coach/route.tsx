import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useDemo } from "@/lib/demo/store";

/** Espace coach : pas d'onglet Administration, pas de gestion de comptes. */
export const Route = createFileRoute("/_app/coach")({
  component: CoachLayout,
});

function CoachLayout() {
  const { me, isAdmin, isCoach } = useDemo();
  const navigate = useNavigate();
  const allowed = isCoach || isAdmin;
  useEffect(() => {
    if (!allowed) navigate({ to: "/tableau-de-bord", replace: true });
  }, [allowed, navigate]);
  if (!allowed || !me) return null;
  return <Outlet />;
}
