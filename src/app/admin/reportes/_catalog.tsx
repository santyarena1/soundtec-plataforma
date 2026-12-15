import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { CatalogReport, PricesReport } from "@/lib/reports/types";
import { Panel, Quiet, SubHead, shortDate } from "../_dashboard/ui";
import { Figure, Row, RowList, codeName, daysSince, pctText } from "./_ui";

/** Nuevos detectados, altas, costos, stock, fichas y sincronizaciones (solo administradores). */
export function CatalogSection({ data, now }: { data: CatalogReport; now: Date }) {
  const pc = data.priceChanges;
  return (
    <>
      <Panel eyebrow="Catálogo de proveedores" title="Nuevos detectados para aprobar" action={{ href: "/admin/sync", label: "Sincronización" }} className="lg:col-span-2">
        <div id="catalogo" className="scroll-mt-24" />
        <p className="-mt-1 mb-3 text-xs text-muted-foreground">
          Están publicados en la web del fabricante y no en el sistema. Se crean o se descartan desde la corrida; lo descartado no vuelve a aparecer.
        </p>
        {data.pendingNew.length === 0 ? (
          <Quiet>No hay productos nuevos esperando aprobación.</Quiet>
        ) : (
          <RowList>
            {data.pendingNew.map((g) => (
              <Row
                key={`${g.runId}-${g.brand}`}
                testId="report-pending-new"
                href={`/admin/sync/corridas/${g.runId}`}
                label={
                  <>
                    <span className="font-medium">{g.brand}</span> <span className="text-muted-foreground">· {g.samples.join(", ")}{g.count > g.samples.length ? "…" : ""}</span>
                  </>
                }
                hint={g.sourceLabel}
                value={`${g.count.toLocaleString("es-AR")} para revisar`}
                tone="warn"
              />
            ))}
          </RowList>
        )}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Figure value={data.created.total} label={`productos creados (${data.created.bySync.toLocaleString("es-AR")} por sincronización)`} href="/admin/products?active=yes" />
          <Figure value={data.content.photos} label="con fotos actualizadas" />
          <Figure value={data.content.sheets} label="con ficha o textos actualizados" />
          <Figure value={data.syncProblems.length + data.lateSources.length} label="sincronizaciones con problemas" tone="warn" href="#sincronizaciones" />
        </div>
        {data.created.recent.length ? (
          <>
            <SubHead aside="los más recientes">Productos creados</SubHead>
            <RowList>
              {data.created.recent.map((p) => (
                <Row key={p.productId} href={`/admin/products/${p.productId}`} label={codeName(p)} hint={p.brand ?? undefined} value={shortDate(p.at)} />
              ))}
            </RowList>
          </>
        ) : null}
      </Panel>

      <Panel eyebrow="Catálogo de proveedores" title="Cambios de costo" action={{ href: "/admin/sync", label: "Corridas" }}>
        <div id="costos" className="scroll-mt-24" />
        {pc.ups + pc.downs === 0 ? (
          <Quiet>Las sincronizaciones del período no cambiaron costos. Las ediciones a mano y los Excel importados no entran acá.</Quiet>
        ) : (
          <>
            <div className="mb-3 flex gap-3">
              <div className="rounded-md bg-destructive/5 px-3 py-2">
                <p className="flex items-center gap-1 text-lg font-semibold leading-tight text-destructive tabular-nums">
                  <ArrowUpRight className="h-4 w-4" /> {pc.ups.toLocaleString("es-AR")}
                </p>
                <p className="text-[11px] text-muted-foreground">subas{pc.avgUpPct != null ? ` · prom. +${pc.avgUpPct} %` : ""}</p>
              </div>
              <div className="rounded-md bg-success/5 px-3 py-2">
                <p className="flex items-center gap-1 text-lg font-semibold leading-tight text-success tabular-nums">
                  <ArrowDownRight className="h-4 w-4" /> {pc.downs.toLocaleString("es-AR")}
                </p>
                <p className="text-[11px] text-muted-foreground">bajas{pc.avgDownPct != null ? ` · prom. ${pc.avgDownPct} %` : ""}</p>
              </div>
            </div>
            <SubHead>Por marca</SubHead>
            <p className="text-sm">
              {pc.byBrand.slice(0, 8).map((b, i) => (
                <span key={b.brand} className="whitespace-nowrap">
                  {i > 0 ? <span className="text-muted-foreground"> · </span> : null}
                  {b.brand} {b.ups ? <span className="text-destructive tabular-nums">{b.ups}↑</span> : null}
                  {b.ups && b.downs ? " " : null}
                  {b.downs ? <span className="text-success tabular-nums">{b.downs}↓</span> : null}
                </span>
              ))}
            </p>
            {pc.biggestUps.length ? <SubHead>Subas más grandes</SubHead> : null}
            <RowList>
              {pc.biggestUps.map((c) => (
                <Row key={c.productId} href={`/admin/products/${c.productId}`} label={codeName(c)} hint={`${c.brand ?? "Sin marca"} · USD ${c.from} → ${c.to}`} value={pctText(c.pct)} tone="up" />
              ))}
            </RowList>
            {pc.biggestDowns.length ? <SubHead>Bajas más grandes</SubHead> : null}
            <RowList>
              {pc.biggestDowns.map((c) => (
                <Row key={c.productId} href={`/admin/products/${c.productId}`} label={codeName(c)} hint={`${c.brand ?? "Sin marca"} · USD ${c.from} → ${c.to}`} value={pctText(c.pct)} tone="down" />
              ))}
            </RowList>
          </>
        )}
      </Panel>

      <Panel eyebrow="Catálogo de proveedores" title="Stock">
        <div id="stock" className="scroll-mt-24" />
        {data.stock.wentOutCount + data.stock.cameBackCount === 0 ? (
          <Quiet>Ningún producto quedó sin stock ni volvió en el período (según las sincronizaciones).</Quiet>
        ) : (
          <>
            <SubHead aside={data.stock.wentOutCount.toLocaleString("es-AR")}>Quedaron sin stock</SubHead>
            {data.stock.wentOut.length ? (
              <RowList>
                {data.stock.wentOut.map((m) => (
                  <Row key={m.productId} href={`/admin/products/${m.productId}`} label={codeName(m)} hint={m.brand ?? undefined} value={shortDate(m.at)} />
                ))}
              </RowList>
            ) : (
              <Quiet>Ninguno.</Quiet>
            )}
            <SubHead aside={data.stock.cameBackCount.toLocaleString("es-AR")}>Volvieron a tener stock</SubHead>
            {data.stock.cameBack.length ? (
              <RowList>
                {data.stock.cameBack.map((m) => (
                  <Row key={m.productId} href={`/admin/products/${m.productId}`} label={codeName(m)} hint={m.brand ?? undefined} value={shortDate(m.at)} />
                ))}
              </RowList>
            ) : (
              <Quiet>Ninguno.</Quiet>
            )}
          </>
        )}
        <div id="sincronizaciones" className="scroll-mt-24" />
        <SubHead>Sincronizaciones con problemas</SubHead>
        {data.syncProblems.length + data.lateSources.length === 0 ? (
          <Quiet>Todas las fuentes al día y sin errores en el período.</Quiet>
        ) : (
          <RowList>
            {data.lateSources.map((l) => (
              <Row key={l.label} href="/admin/sync" label={l.label} hint={l.detail ?? (l.lastAppliedAt ? `Última aplicada ${daysSince(l.lastAppliedAt, now)}` : "Nunca se aplicó")} value={l.state} tone="warn" />
            ))}
            {data.syncProblems.map((p) => (
              <Row
                key={p.runId}
                href={`/admin/sync/corridas/${p.runId}`}
                label={p.label}
                hint={p.error ?? `Corrida del ${shortDate(p.at)}`}
                value={p.status === "FAILED" ? "Falló" : `${p.errors.toLocaleString("es-AR")} con error`}
                tone="warn"
              />
            ))}
          </RowList>
        )}
      </Panel>
    </>
  );
}

export function PricesSection({ data, now }: { data: PricesReport; now: Date }) {
  return (
    <Panel eyebrow="Precios" title="Para revisar" action={{ href: "/admin/price-reviews", label: "Revisión de cambios" }}>
      <div id="precios" className="scroll-mt-24" />
      <div className="grid grid-cols-3 gap-2">
        <Figure value={data.pendingReviews} label="revisiones esperando «Aplicar»" tone="warn" href="/admin/price-reviews" />
        <Figure value={data.appliedReviews} label="aplicadas en el período" href="/admin/price-reviews?estado=APPLIED" />
        <Figure value={data.zeroCost} label="activos con costo 0 sin «Consultá precio»" tone="warn" href="/admin/products?active=yes&noprice=1" />
      </div>
      {data.pendingList.length ? (
        <>
          <SubHead>Pendientes</SubHead>
          <RowList>
            {data.pendingList.map((r) => (
              <Row key={r.id} href={`/admin/price-reviews/${r.id}`} label={r.title} hint={`${r.affectedProducts.toLocaleString("es-AR")} productos`} value={daysSince(r.createdAt, now)} tone="warn" />
            ))}
          </RowList>
        </>
      ) : null}
      {data.zeroCost > 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">
          Productos activos sin costo cargado que no están marcados «Consultá precio» a propósito: el cliente los ve a consultar. El listado filtrado incluye también los marcados a consultar.
        </p>
      ) : null}
    </Panel>
  );
}
