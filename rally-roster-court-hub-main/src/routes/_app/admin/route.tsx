import { createFileRoute, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useDemo } from "@/lib/demo/store";

export const Route = createFileRoute("/_app/admin")({
  component: AdminLayout,
});

function AdminLayout() {
  const { isAdmin } = useDemo();
  const navigate = useNavigate();
  useEffect(() => {
    if (!isAdmin) navigate({ to: "/tableau-de-bord", replace: true });
  }, [isAdmin, navigate]);
  if (!isAdmin) return null;
  return <Outlet />;
}
