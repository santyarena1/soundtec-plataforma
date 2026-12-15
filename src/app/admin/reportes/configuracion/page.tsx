import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth-helpers";
import { getSetting } from "@/lib/settings";
import { appUrl } from "@/lib/app-url";
import { DAY_MS } from "@/lib/dashboard/periods";
import { DIGEST_SECTIONS, DIGEST_SENT_KEY, NOTICE_STATE_KEY } from "@/lib/reports/digest-settings";
import { buildNewProductsNotice, parseNoticeState, pickNoticeItems } from "@/lib/reports/new-products-notice";
import { PageHeader } from "@/components/ui/page-header";
import { isSimulatedTransport } from "@/server/mail/transactional";
import { buildDigest, digestRecipients, getDigestSettings, listStaffRecipients } from "@/server/reports/send";
import { loadDetectionRuns } from "@/server/reports/load";
import { ReportMailForm } from "./_form";

export const metadata = { title: "Admin · Reportes por mail" };
export const dynamic = "force-dynamic";

const ART = "America/Argentina/Buenos_Aires";
const when = (d: Date) => d.toLocaleString("es-AR", { timeZone: ART, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Preview({ title, hint, html, testId }: { title: string; hint: string; html: string | null; testId: string }) {
  return (
    <section className="flex min-w-0 flex-col rounded-lg border border-border bg-card shadow-card" data-testid={testId}>
      <header className="px-5 pt-4">
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </header>
      <div className="p-3">
        {html ? (
          <iframe title={title} srcDoc={html} sandbox="" className="h-[720px] w-full rounded-md border border-border bg-white" />
        ) : (
          <p className="rounded-md bg-secondary/50 px-3 py-2.5 text-sm text-muted-foreground">Con los datos de hoy no hay nada para mandar: este mail no saldría.</p>
        )}
      </div>
    </section>
  );
}

export default async function ReportMailSettingsPage() {
  const { isAdmin } = await requireStaff("reports.view");
  if (!isAdmin) redirect("/admin/reportes");
  const now = new Date();
  const settings = await getDigestSettings();
  const daily = settings.frequency === "daily";
  const range = { from: new Date(now.getTime() - (daily ? 1 : 7) * DAY_MS), to: now, label: daily ? "las últimas 24 horas" : "la semana" };
  const [staff, recipients, digest, runs, sentKey, noticeRaw] = await Promise.all([
    listStaffRecipients(),
    digestRecipients(settings),
    buildDigest({ ...settings, sections: settings.sections.length ? settings.sections : DIGEST_SECTIONS.map((s) => s.key) }, range, now).catch((error) => {
      console.error("[reportes] vista previa del resumen", error);
      return null;
    }),
    loadDetectionRuns().catch(() => []),
    getSetting(DIGEST_SENT_KEY, ""),
    getSetting(NOTICE_STATE_KEY, ""),
  ]);
  const newest = runs.reduce((max, r) => Math.max(max, r.startedAt.getTime()), 0);
  const noticeItems = pickNoticeItems(runs, [], new Date(newest || now.getTime()));
  const notice = buildNewProductsNotice(noticeItems, appUrl());
  const noticeState = parseNoticeState(noticeRaw);
  const simulated = isSimulatedTransport();

  return (
    <div className="mx-auto max-w-[1480px] space-y-6">
      <Link href="/admin/reportes" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Reportes
      </Link>
      <PageHeader
        title="Reportes por mail"
        description="El resumen de novedades y el aviso de productos nuevos salen por la casilla del portal (portal@), con el tope por hora de Configuración › Correo: si se pasa, esperan en cola."
      />
      {simulated ? (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Modo de prueba local: los mails no salen a internet, se guardan como archivo (MAIL_TRANSPORT=stream).</p>
      ) : null}
      <p className="text-sm text-muted-foreground" data-testid="report-mail-status">
        Hoy le llega a: <span className="font-medium text-foreground">{recipients.length ? recipients.join(", ") : "nadie (no hay destinatarios con mail)"}</span>.{" "}
        Último resumen: {sentKey ? sentKey.replace("semanal:", "semanal del ").replace("diario:", "diario del ") : "todavía ninguno"}. Último aviso de productos nuevos:{" "}
        {noticeState.lastSentAt ? when(new Date(noticeState.lastSentAt)) : "todavía ninguno"}.
      </p>

      <ReportMailForm
        simulated={simulated}
        staff={staff.map((u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, isActive: u.isActive }))}
        initial={{ frequency: settings.frequency, sections: settings.sections, userIds: settings.userIds, extraEmails: settings.extraEmails.join(", "), instantNew: settings.instantNew }}
      />

      <div className="grid gap-4 xl:grid-cols-2">
        <Preview
          testId="report-digest-preview"
          title={digest ? `Vista previa: ${digest.subject}` : "Vista previa del resumen"}
          hint={`Con los datos de ${range.label}, tal como saldría ahora.`}
          html={digest?.html ?? null}
        />
        <Preview
          testId="report-notice-preview"
          title={notice ? `Vista previa: ${notice.subject}` : "Vista previa del aviso de productos nuevos"}
          hint="Con los pendientes de la última sincronización de cada fuente (en el aviso real van solo los que no se avisaron)."
          html={notice?.html ?? null}
        />
      </div>
    </div>
  );
}
