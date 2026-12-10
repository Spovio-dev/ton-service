import { initials } from "@/lib/spovio";
import { cn } from "@/lib/utils";

const TONES = [
  "bg-mint-soft text-court",
  "bg-clay-soft text-clay-foreground",
  "bg-ball text-ball-foreground",
  "bg-secondary text-secondary-foreground",
  "bg-court text-court-foreground",
  "bg-warning-soft text-clay-foreground",
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function UserAvatar({
  name,
  size = "md",
  online,
  className,
}: {
  name: string;
  size?: "sm" | "md" | "lg" | "xl";
  online?: boolean;
  className?: string;
}) {
  const sizes = {
    sm: "size-8 text-xs",
    md: "size-10 text-sm",
    lg: "size-14 text-base",
    xl: "size-20 text-xl",
  };
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      <span
        className={cn(
          "inline-flex items-center justify-center rounded-full font-semibold ring-2 ring-card",
          sizes[size],
          TONES[hash(name) % TONES.length],
        )}
        aria-hidden="true"
      >
        {initials(name)}
      </span>
      {online ? (
        <span className="absolute right-0 bottom-0 size-3 rounded-full bg-success ring-2 ring-card" />
      ) : null}
    </span>
  );
}
