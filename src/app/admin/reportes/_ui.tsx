import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/** Fila de una lista de Reportes: lo que es, un dato a la derecha y adónde lleva. */
export function Row({
  href,
  label,
  hint,
  value,
  tone,
  testId,
}: {
  href?: string;
  label: React.ReactNode;
  hint?: React.ReactNode;
  value?: React.ReactNode;
  tone?: "up" | "down" | "warn" | "muted";
  testId?: string;
}) {
  const content = (
    <>
      <span className="min-w-0">
        <span className="block truncate text-sm text-foreground group-hover:text-accent">{label}</span>
        {hint ? <span className="block truncate text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      {value !== undefined ? (
        <span
          className={cn(
            "shrink-0 text-xs font-semibold tabular-nums",
            tone === "up" && "text-destructive",
            tone === "down" && "text-success",
            tone === "warn" && "text-warning",
            (tone === "muted" || !tone) && "text-muted-foreground"
          )}
        >
          {value}
        </span>
      ) : null}
    </>
  );
  const cls = "group flex items-center justify-between gap-3 py-2";
  return (
    <li data-testid={testId}>
      {href ? (
        <Link href={href} className={cn(cls, "-mx-2 rounded-md px-2 hover:bg-accent/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}>
          {content}
        </Link>
      ) : (
        <div className={cls}>{content}</div>
      )}
    </li>
  );
}

export function RowList({ children, className }: { children: React.ReactNode; className?: string }) {
  return <ul className={cn("divide-y divide-border", className)}>{children}</ul>;
}

/** Número grande con su rótulo (fila de cifras arriba de cada bloque). */
export function Figure({ value, label, href, tone }: { value: number; label: string; href?: string; tone?: "warn" | "ok" | "plain" }) {
  const body = (
    <>
      <span className={cn("block text-2xl font-semibold leading-tight tabular-nums", tone === "warn" && value > 0 && "text-warning", tone === "ok" && "text-success")}>
        {value.toLocaleString("es-AR")}
      </span>
      <span className="block text-xs text-muted-foreground group-hover:text-accent">{label}</span>
    </>
  );
  return href ? (
    <Link href={href} className="group block rounded-md border border-border px-3 py-2.5 transition-colors hover:border-accent/40 hover:bg-accent/5">
      {body}
    </Link>
  ) : (
    <div className="rounded-md border border-border px-3 py-2.5">{body}</div>
  );
}

export const pctText = (pct: number) => `${pct > 0 ? "+" : "−"}${Math.abs(pct).toLocaleString("es-AR", { maximumFractionDigits: 1 })} %`;

export const daysSince = (date: Date, now: Date) => {
  const days = Math.floor((now.getTime() - date.getTime()) / 86_400_000);
  return days <= 0 ? "hoy" : days === 1 ? "hace 1 día" : `hace ${days} días`;
};

export { productLabel as codeName } from "@/lib/reports/aggregate";
