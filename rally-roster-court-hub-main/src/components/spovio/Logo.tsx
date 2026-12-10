import { cn } from "@/lib/utils";

export function LogoMark({ className }: { className?: string }) {
  return (
    <img
      src="/spovio-logo.jpg"
      alt="Spovio"
      className={cn("size-8 rounded-xl bg-white object-contain p-0.5", className)}
    />
  );
}

export function Logo({
  className,
  tone = "dark",
}: {
  className?: string;
  tone?: "dark" | "light";
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span
        className={cn(
          "font-display text-lg tracking-[0.32em] uppercase",
          tone === "light" ? "text-court-foreground" : "text-foreground",
        )}
      >
        Spovio
      </span>
    </span>
  );
}
