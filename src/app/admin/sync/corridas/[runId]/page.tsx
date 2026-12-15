import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth-helpers";
import { PageHeader } from "@/components/ui/page-header";
import { loadRunDetail } from "@/server/sync/run-detail";
import { channelLabel } from "@/lib/sync-sources";
import { friendlySyncError } from "@/lib/sync-run-summary";
import { RunDetailView } from "./_detail";

export const metadata = { title: "Admin · Detalle de sincronización" };
export const dynamic = "force-dynamic";

export default async function SyncRunPage({ params }: { params: Promise<{ runId: string }> }) {
  await requireAdmin();
  const { runId } = await params;
  const detail = await loadRunDetail(runId, { filter: "all", pageSize: 50 });
  if (!detail) notFound();
  const { run } = detail;
  const when = run.startedAt.toLocaleString("es-AR", { dateStyle: "full", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });
  const seconds = run.finishedAt ? Math.max(1, Math.round((run.finishedAt.getTime() - run.startedAt.getTime()) / 1000)) : null;
  const duration = seconds == null ? null : seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;

  return (
    <div className="space-y-6">
      <Link href="/admin/sync" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
        ← Sincronizaciones
      </Link>
      <PageHeader
        title={channelLabel(run.source, run.stats)}
        description={
          <>
            {when}
            {" · "}
            {run.trigger === "CRON" ? "automática" : "manual"}
            {run.mode === "preview" ? " · prueba sin aplicar" : ""}
            {duration ? ` · tardó ${duration}` : ""}
          </>
        }
      />
      <RunDetailView runId={runId} initial={JSON.parse(JSON.stringify(detail))} friendlyError={friendlySyncError(run.error)} />
    </div>
  );
}
