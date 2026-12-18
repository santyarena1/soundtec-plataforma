import type { ClientsReport, HealthReport, SalesReport } from "@/lib/reports/types";
import { mailKindLabel } from "@/lib/mail/transactional/kinds";
import { Panel, Quiet, SubHead, shortDate } from "../_dashboard/ui";
import { CompletenessNote, SearchRanking, ViewRanking } from "../_dashboard/activity-rankings";
import { audienceFilterLabel, type AudienceFilter } from "@/lib/activity/audience";
import { Figure, Row, RowList, codeName, daysSince } from "./_ui";

/**
 * Qué buscan en todo el portal (catálogo público, portal, Soundtec AI y listas):
 * primero lo que no encontraron, después lo más buscado. Mismas listas que el
 * inicio del panel, con el filtro de personas de la pantalla.
 */
export function SearchesSection({ data, audience, now }: { data: ClientsReport; audience: AudienceFilter; now: Date }) {
  const a = data.activity;
  const who = audience === "todos" ? "todos" : audienceFilterLabel(audience).toLowerCase();
  return (
    <Panel eyebrow={`Todo el portal · ${who}`} title="Búsquedas sin resultados">
      <div id="busquedas" className="scroll-mt-24" />
      <CompletenessNote since={a?.completeSince ?? null} />
      <p className="-mt-1 mb-3 text-xs text-muted-foreground">
        {data.noResultsTotal.toLocaleString("es-AR")} de {data.searchesTotal.toLocaleString("es-AR")} búsquedas no trajeron nada. Si es algo que traemos, conviene cargarlo o sumar ese código a la ficha. Cada término abre el buscador de productos.
      </p>
      {a ? (
        <SearchRanking rows={a.zeroResults} zero now={now} empty="Todas las búsquedas del período encontraron algo." testId="report-no-results" />
      ) : data.noResults.length === 0 ? (
        <Quiet>Todas las búsquedas del período encontraron algo.</Quiet>
      ) : (
        <RowList>
          {data.noResults.map((s) => (
            <Row key={s.query} testId="report-no-results" href={`/admin/products?q=${encodeURIComponent(s.query)}`} label={`«${s.query}»`} value={`${s.count} · ${s.visitors} pers.`} tone="warn" />
          ))}
        </RowList>
      )}
      <SubHead aside={a ? `${a.totals.searchPeople.toLocaleString("es-AR")} personas buscaron` : undefined}>Lo más buscado (con resultados)</SubHead>
      {a ? (
        <SearchRanking rows={a.searches} now={now} empty="Sin búsquedas con resultados en el período." testId="report-top-search" />
      ) : (
        <RowList>
          {data.topSearches.map((s) => (
            <Row key={s.query} href={`/admin/products?q=${encodeURIComponent(s.query)}`} label={`«${s.query}»`} value={`${s.visitors.toLocaleString("es-AR")} pers.`} />
          ))}
        </RowList>
      )}
    </Panel>
  );
}

export function ClientsSection({ data, now }: { data: ClientsReport; now: Date }) {
  return (
    <Panel eyebrow="Clientes y portal" title="Cuentas y actividad" action={data.requests ? { href: "/admin/account-requests", label: "Solicitudes" } : undefined}>
      <div id="clientes" className="scroll-mt-24" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {data.requests ? <Figure value={data.requests.pending} label="solicitudes pendientes" tone="warn" href="/admin/account-requests" /> : null}
        {data.requests ? <Figure value={data.requests.approved} label="aprobadas en el período" /> : null}
        <Figure value={data.activated} label="cuentas activadas (crearon su clave)" />
        <Figure value={data.favorites.count} label="favoritos agregados" />
      </div>
      {data.requests && data.requests.oldest.length ? (
        <>
          <SubHead aside="las que más esperan">Solicitudes pendientes</SubHead>
          <RowList>
            {data.requests.oldest.map((r) => (
              <Row
                key={r.id}
                testId="report-account-request"
                href="/admin/account-requests"
                label={r.company}
                hint={`${r.fullName}${r.origin === "staff" ? " · la cargó un vendedor" : ""}`}
                value={daysSince(r.createdAt, now)}
                tone={now.getTime() - r.createdAt.getTime() > 2 * 86_400_000 ? "warn" : "muted"}
              />
            ))}
          </RowList>
        </>
      ) : null}
      {data.topClients ? (
        <>
          <SubHead aside="vistas · búsquedas · favoritos">Clientes más activos</SubHead>
          {data.topClients.length === 0 ? (
            <Quiet>Ningún cliente identificado usó el portal en el período.</Quiet>
          ) : (
            <RowList>
              {data.topClients.map((c) => (
                <Row key={c.clientId} href={`/admin/clients/${c.clientId}`} label={c.company} value={`${c.views} · ${c.searches} · ${c.favorites}`} />
              ))}
            </RowList>
          )}
        </>
      ) : null}
      <SubHead aside={data.activity ? `${data.activity.totals.views.toLocaleString("es-AR")} vistas · ${data.activity.totals.viewPeople.toLocaleString("es-AR")} personas` : "personas distintas"}>Fichas más vistas</SubHead>
      {data.activity ? (
        <ViewRanking rows={data.activity.views} now={now} empty="Sin fichas abiertas en el período." testId="report-viewed" />
      ) : data.topViewed.length === 0 ? (
        <Quiet>Sin vistas de fichas en el período.</Quiet>
      ) : (
        <RowList>
          {data.topViewed.map((p) => (
            <Row key={p.productId} href={`/admin/products/${p.productId}`} label={codeName(p)} hint={p.brand ?? undefined} value={p.visitors.toLocaleString("es-AR")} />
          ))}
        </RowList>
      )}
      {data.favorites.top.length ? (
        <>
          <SubHead>Más guardados en favoritos</SubHead>
          <RowList>
            {data.favorites.top.map((p) => (
              <Row key={p.productId} href={`/admin/products/${p.productId}`} label={codeName(p)} hint={p.brand ?? undefined} value={p.count.toLocaleString("es-AR")} />
            ))}
          </RowList>
        </>
      ) : null}
    </Panel>
  );
}

export function SalesSection({ data }: { data: SalesReport }) {
  return (
    <Panel eyebrow="Ventas" title={data.all ? "Cotizaciones por vendedor" : "Tus cotizaciones"} action={{ href: "/admin/quotes", label: "Cotizaciones" }}>
      <div id="ventas" className="scroll-mt-24" />
      <div className="grid grid-cols-3 gap-2">
        <Figure value={data.created} label="cotizaciones nuevas" />
        <Figure value={data.issued} label="emitidas (PDF al cliente)" />
        <Figure value={data.requests.waiting} label="pedidos sin responder" tone="warn" href="/admin/requests" />
      </div>
      {data.bySeller.length === 0 ? (
        <div className="mt-3">
          <Quiet>No hubo cotizaciones nuevas ni emitidas en el período.</Quiet>
        </div>
      ) : (
        <>
          <SubHead aside="nuevas · emitidas">{data.all ? "Por vendedor" : "Detalle"}</SubHead>
          <RowList>
            {data.bySeller.map((s) => (
              <Row key={s.userId} testId="report-seller" label={s.name} value={`${s.created} · ${s.issued}`} />
            ))}
          </RowList>
        </>
      )}
      {data.requests.total ? (
        <>
          <SubHead>Del portal</SubHead>
          <RowList>
            {data.requests.orders ? <Row href="/admin/requests" label="Pedidos" value={data.requests.orders} /> : null}
            {data.requests.quotes ? <Row href="/admin/requests" label="Pedidos de cotización" value={data.requests.quotes} /> : null}
            {data.requests.consultations ? <Row href="/admin/requests" label="Consultas" value={data.requests.consultations} /> : null}
          </RowList>
        </>
      ) : null}
    </Panel>
  );
}

export function HealthSection({ data }: { data: HealthReport }) {
  return (
    <Panel eyebrow="Salud" title="Mails del portal" action={{ href: "/admin/settings/correo", label: "Correo" }}>
      <div id="salud" className="scroll-mt-24" />
      <div className="grid grid-cols-2 gap-2">
        <Figure value={data.mailFailed} label="no salieron en el período" tone="warn" href="/admin/settings/correo" />
        <Figure value={data.mailQueued} label="en cola esperando cupo" tone="warn" href="/admin/settings/correo" />
      </div>
      {data.mailFailedRecent.length ? (
        <>
          <SubHead>Últimos que fallaron</SubHead>
          <RowList>
            {data.mailFailedRecent.map((m) => (
              <Row key={m.id} href="/admin/settings/correo" label={m.subject} hint={`${mailKindLabel(m.kind)} · ${m.to}${m.error ? ` · ${m.error}` : ""}`} value={shortDate(m.at)} tone="warn" />
            ))}
          </RowList>
        </>
      ) : (
        <div className="mt-3">
          <Quiet>Todos los mails del período salieron.</Quiet>
        </div>
      )}
    </Panel>
  );
}
