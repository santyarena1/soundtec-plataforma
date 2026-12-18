import Link from "next/link";
import { BadgePercent } from "lucide-react";
import { requireAdmin } from "@/lib/auth-helpers";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDate } from "@/lib/utils";
import { formatCotrNumber } from "@/lib/cotizador/core";
import { listDiscountRequests } from "@/server/cotizador/discounts";
import { getCotizadorSettings, highestUsedSequence } from "@/server/cotizador/settings";
import { DiscountDecision } from "./discount-decision";
import { CotizadorSettingsForm } from "./settings-form";

export const metadata = { title: "Cotizador" };

const pct = (n: number) => `${Number(n.toFixed(2)).toLocaleString("es-AR")} %`;

/**
 * Lo que el Cotizador necesita de un administrador: aprobar o rechazar los
 * pedidos de descuento de los vendedores y la configuración (numeración COTR,
 * validez y condiciones por defecto).
 */
export default async function CotizadorAdminPage({ searchParams }: { searchParams: Promise<{ pedido?: string }> }) {
  await requireAdmin();
  const { pedido } = await searchParams;
  const [pending, done, settings, highest] = await Promise.all([
    listDiscountRequests({ status: "PENDING" }),
    listDiscountRequests({ status: "DONE" }),
    getCotizadorSettings(),
    highestUsedSequence(),
  ]);
  const focused = pedido ? [...pending, ...done].find((r) => r.id === pedido) ?? null : null;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Cotizador"
        description="Los vendedores arman cotizaciones desde el catálogo del portal y no pueden poner descuentos: los piden acá. Lo que apruebes se aplica al instante en esa cotización."
        actions={
          <Link href="/portal/cotizaciones" className="inline-flex h-10 items-center rounded-md border border-border bg-card px-4 text-sm font-medium hover:bg-secondary">
            Ver todas las cotizaciones
          </Link>
        }
      />

      {focused && focused.status !== "PENDING" ? (
        <p className="rounded-lg border border-border bg-secondary/40 px-4 py-3 text-sm">
          Ese pedido ({focused.quoteNumber}) ya se resolvió: {focused.status === "APPROVED" ? `aprobado ${pct(focused.approvedPercent ?? 0)}` : "rechazado"} por {focused.decidedBy}.
        </p>
      ) : null}

      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <BadgePercent className="h-5 w-5 text-warning" aria-hidden /> Pedidos de descuento
          {pending.length ? <span className="rounded-full bg-warning/15 px-2.5 py-0.5 text-sm font-semibold text-warning">{pending.length} esperando</span> : null}
        </h2>
        {pending.length === 0 ? (
          <EmptyState icon={<BadgePercent className="h-5 w-5" />} title="No hay pedidos esperando" description="Cuando un vendedor pida un descuento te llega un mail y aparece acá." />
        ) : (
          <ul className="space-y-4">
            {pending.map((r) => (
              <li key={r.id} id={`pedido-${r.id}`}>
                <DiscountDecision request={{ ...r, createdAt: r.createdAt.toISOString() }} highlighted={r.id === pedido} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {done.length ? (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">Resueltos hace poco</h2>
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="bg-secondary/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Cotización</th>
                  <th className="px-3 py-2">Para</th>
                  <th className="px-3 py-2">Pidió</th>
                  <th className="px-3 py-2">Resultado</th>
                  <th className="px-3 py-2">Cuándo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {done.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2">
                      <Link href={`/portal/cotizaciones/${r.quoteId}`} className="font-semibold text-primary hover:underline">
                        {r.quoteNumber}
                      </Link>
                      <span className="block text-xs text-muted-foreground">{r.clientName}</span>
                    </td>
                    <td className="px-3 py-2">{r.target.kind === "line" ? r.target.name : "Toda la cotización"}</td>
                    <td className="px-3 py-2">{r.sellerName}</td>
                    <td className={`px-3 py-2 font-medium ${r.status === "APPROVED" ? "text-success" : "text-destructive"}`}>
                      {r.status === "APPROVED" ? `Aprobado ${pct(r.approvedPercent ?? 0)}` : "Rechazado"} · {r.decidedBy}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">{r.decidedAt ? formatDate(r.decidedAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className="space-y-3" id="configuracion">
        <h2 className="text-lg font-semibold">Configuración</h2>
        <CotizadorSettingsForm
          initial={settings}
          suggestion={highest ? `La última usada es la ${formatCotrNumber(highest)}.` : "Todavía no se usó ninguna."}
        />
      </section>
    </div>
  );
}
