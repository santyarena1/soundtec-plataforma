import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { PERMISSION_GROUPS, PRICE_ACCESS_OPTIONS, parsePermissions, permissionsHave, resolveEffectivePermissions } from "@/lib/permissions";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { UserFormModal } from "@/components/admin/user-form-modal";
import { UserActions } from "@/components/admin/user-actions";
import { formatDate } from "@/lib/utils";
import { AdminQuotesCard, canSeeQuoterQuotes, parseQuoteFilter } from "@/components/cotizador/admin-quotes-card";
import { USER_TYPE_LABEL, loadUserFormOptions } from "@/server/users-ui";
import { ViewAsButton } from "@/components/impersonation/view-as-button";
import { canImpersonate } from "@/lib/impersonation/token";
import { listImpersonationLogs } from "@/server/impersonation";
import { PortalAccessCard } from "@/components/admin/portal-access-card";
import { loadClientPortalAccessSummary, loadPortalAccessOptions } from "@/server/portal-access-admin";

export const metadata = { title: "Admin · Usuario" };

const VIEW_END_LABEL: Record<string, string> = {
  salir: "Salió",
  vencida: "Venció",
  sesion: "Cerró sesión",
  admin: "Admin sin permiso",
  objetivo: "Usuario cambió",
};

export default async function Page({ params, searchParams }: { params: { id: string }; searchParams?: { vista?: string; hechas?: string; asignadas?: string } }) {
  const { user: actor, permissions: actorPerms, isAdmin } = await requireStaff(["users.view", "clients.portal_users"]);
  const seesTeam = permissionsHave(actorPerms, "users.view");
  const [user, options, pendingInvite] = await Promise.all([
    prisma.user.findUnique({
      where: { id: params.id },
      include: {
        client: { select: { id: true, companyName: true } },
        customRole: { select: { id: true, name: true, permissionsJson: true, isActive: true } },
        _count: { select: { requests: true, ownedQuotes: true, ownedClients: true } },
      },
    }),
    loadUserFormOptions(),
    prisma.accountActivationToken.findFirst({ where: { userId: params.id, usedAt: null, expiresAt: { gt: new Date() } }, select: { expiresAt: true } }),
  ]);
  if (!user) notFound();
  // Sin «Ver usuarios» (ej. vendedor): solo accesos al portal de empresas a su cargo.
  const ownsClient = isAdmin || permissionsHave(actorPerms, "clients.view_all") || (user.clientId ? (await prisma.client.findUnique({ where: { id: user.clientId }, select: { ownerId: true } }))?.ownerId === actor.id : false);
  if (!seesTeam && (user.role !== "CLIENT" || !ownsClient)) redirect("/admin/users");

  const canManageThis =
    (permissionsHave(actorPerms, "users.manage") &&
      (actor.role === "SUPER_ADMIN" || (actor.role === "ADMIN" ? user.role !== "SUPER_ADMIN" : user.role === "STAFF" || user.role === "CLIENT"))) ||
    (permissionsHave(actorPerms, "clients.portal_users") && user.role === "CLIENT" && ownsClient);
  const canDelete = canManageThis && !user._count.requests && !user._count.ownedQuotes && !user._count.ownedClients && user.id !== actor.id;
  const effective = resolveEffectivePermissions({
    baseRole: user.role,
    customPermissions: user.customRole?.isActive ? parsePermissions(user.customRole.permissionsJson) : null,
  });
  // «Ver como este usuario»: solo admins, nunca sobre otro admin ni sobre uno mismo.
  const canViewAs = isAdmin && canImpersonate(actor, user).ok;
  const viewLogs = isAdmin ? await listImpersonationLogs(user.id, 10) : [];
  // «Qué puede ver y usar»: es de la empresa y lo heredan sus usuarios del portal.
  const portalAccess = user.role === "CLIENT" && user.client ? await loadClientPortalAccessSummary(user.client.id) : null;
  const canEditAccess =
    !!portalAccess &&
    ownsClient &&
    (permissionsHave(actorPerms, "clients.commercial") || permissionsHave(actorPerms, "clients.portal_users") || permissionsHave(actorPerms, "visibility.manage"));
  const accessOptions = canEditAccess ? await loadPortalAccessOptions() : null;
  const priceLabel = PRICE_ACCESS_OPTIONS.find((o) => o.value === (effective.fullAccess ? "full" : effective.priceAccess ?? "none"))?.label;

  return (
    <div className="space-y-6">
      <Link href="/admin/users" className="text-sm text-muted-foreground">
        ← Volver a usuarios
      </Link>
      <PageHeader
        title={user.name}
        description={user.email}
        actions={
          canManageThis || canViewAs ? (
            <div className="flex flex-wrap items-center gap-2">
              {canViewAs ? <ViewAsButton userId={user.id} name={user.name} /> : null}
              {canManageThis ? (
                <UserFormModal
                  user={user}
                  clients={options.clients}
                  roles={options.roles}
                  isSuper={actor.role === "SUPER_ADMIN"}
                  isAdmin={actor.role === "ADMIN" || actor.role === "SUPER_ADMIN"}
                  triggerLabel="Editar usuario"
                />
              ) : null}
            </div>
          ) : null
        }
      />
      {searchParams?.vista && searchParams.vista !== "salir" ? (
        <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
          {searchParams.vista === "vencida" ? "La vista «Ver como» venció (30 minutos). Volviste a tu usuario." : "La vista «Ver como» se cerró porque dejó de ser válida. Volviste a tu usuario."}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Badge tone={user.role === "CLIENT" ? "muted" : "primary"}>{USER_TYPE_LABEL[user.role]}</Badge>
        {user.customRole && user.role !== "ADMIN" && user.role !== "SUPER_ADMIN" ? <Badge tone="accent">{user.customRole.name}</Badge> : null}
        <Badge tone={user.isActive ? "success" : "muted"}>{user.isActive ? "Activo" : "Inactivo"}</Badge>
        {user.mustChangePassword ? <Badge tone="warning">Clave temporal: la cambia al entrar</Badge> : null}
        {pendingInvite ? <Badge tone="warning">Invitación pendiente (vence {formatDate(pendingInvite.expiresAt)})</Badge> : null}
      </div>

      {user.role === "CLIENT" ? (
        <Card>
          <CardContent className="p-5">
            {user.client ? (
              <>
                <p className="text-xs text-muted-foreground">Empresa</p>
                <Link className="font-medium text-primary hover:underline" href={`/admin/clients/${user.client.id}`}>
                  {user.client.companyName}
                </Link>
                <p className="mt-1 text-xs text-muted-foreground">Los precios y descuentos que ve salen de las condiciones comerciales de la empresa.</p>
              </>
            ) : (
              <p className="text-warning">Este usuario no tiene empresa vinculada. Editalo para asignarla.</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {portalAccess && user.client ? (
        <PortalAccessCard
          clientId={user.client.id}
          clientName={user.client.companyName}
          access={portalAccess.access}
          summary={portalAccess.summary}
          options={accessOptions}
          canEdit={canEditAccess}
          discountsHref={`/admin/clients/${user.client.id}?tab=pricing`}
        />
      ) : null}

      <Card>
        <CardContent className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          <Info label="Teléfono" value={user.phone || "No informado"} />
          <Info label="Último acceso" value={user.lastLoginAt ? formatDate(user.lastLoginAt) : "Nunca ingresó"} />
          <Info label="Clave cambiada" value={user.passwordChangedAt ? formatDate(user.passwordChangedAt) : "—"} />
          <Info label="Alta" value={formatDate(user.createdAt)} />
          {user.role !== "CLIENT" ? (
            <>
              <Info label="Firma en cotizaciones" value={user.quoteSignName || user.name} />
              <Info label="Cargo en la firma" value={user.quoteSignTitle || "No informado"} />
              <Info label="Cotizaciones" value={String(user._count.ownedQuotes)} />
              <Info label="Clientes a cargo" value={String(user._count.ownedClients)} />
            </>
          ) : null}
        </CardContent>
      </Card>

      {user.role === "STAFF" ? (
        <Card>
          <CardContent className="space-y-3 p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">Qué puede hacer</h2>
              <Link href="/admin/users?vista=roles" className="text-xs text-primary hover:underline">
                Editar el rol {user.customRole?.name ?? ""}
              </Link>
            </div>
            {!user.customRole ? <p className="text-sm text-warning">No tiene rol: solo ve el inicio del panel. Asignale uno.</p> : null}
            <p className="text-sm">
              <span className="text-muted-foreground">Precios:</span> <span className="font-medium">{priceLabel}</span>
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {PERMISSION_GROUPS.filter((g) => !g.portal).map((g) => {
                const allowed = g.items.filter((i) => permissionsHave(effective, i.scope));
                if (!allowed.length) return null;
                return (
                  <div key={g.title}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.title}</p>
                    <ul className="mt-1 space-y-0.5 text-sm">
                      {allowed.map((i) => (
                        <li key={i.scope}>· {i.label}</li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="space-y-3 p-5">
          <h2 className="font-semibold">Acceso</h2>
          <UserActions id={user.id} email={user.email} name={user.name} isActive={user.isActive} canDelete={canDelete} canManage={canManageThis} twoFactorEnabled={user.twoFactorEnabled} />
          {canManageThis && !canDelete && user.id !== actor.id ? (
            <p className="text-sm text-muted-foreground">No se puede eliminar porque tiene pedidos, cotizaciones o clientes a cargo. Desactivalo para conservar el historial.</p>
          ) : null}
        </CardContent>
      </Card>

      {canSeeQuoterQuotes(actor, actorPerms) ? <UserQuoterQuotes userId={user.id} role={user.role} clientId={user.clientId} params={searchParams ?? {}} /> : null}

      {isAdmin && (canViewAs || viewLogs.length) ? <ViewLogCard logs={viewLogs} /> : null}
    </div>
  );
}

function ViewLogCard({ logs }: { logs: Awaited<ReturnType<typeof listImpersonationLogs>> }) {
  return (
    <Card>
      <CardContent className="space-y-2 p-5">
        <h2 className="font-semibold">Vistas de admin</h2>
        <p className="text-xs text-muted-foreground">Cada vez que un administrador miró el sistema como este usuario (solo lectura).</p>
        {logs.length ? (
          <ul className="divide-y divide-border text-sm" data-testid="vistas-admin">
            {logs.map((l) => {
              const open = !l.endedAt && l.expiresAt > new Date();
              return (
                <li key={l.id} className="flex flex-wrap items-baseline justify-between gap-2 py-1.5">
                  <span className="min-w-0 break-all">{l.adminEmail}</span>
                  <span className="text-xs text-muted-foreground">
                    {l.startedAt.toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" })}
                    {" · "}
                    {open ? "en curso" : l.endedAt ? `${VIEW_END_LABEL[l.endReason ?? ""] ?? "Terminó"} ${l.endedAt.toLocaleTimeString("es-AR", { timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" })}` : "venció sin salir"}
                    {l.renewals ? ` · renovada ${l.renewals}×` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Ningún administrador miró como este usuario.</p>
        )}
      </CardContent>
    </Card>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p>{value}</p>
    </div>
  );
}

/** Cotizaciones del Cotizador del usuario: las que hizo y las que tiene asignadas; para un usuario de cliente, las de su empresa. */
function UserQuoterQuotes({ userId, role, clientId, params }: { userId: string; role: string; clientId: string | null; params: { hechas?: string; asignadas?: string } }) {
  const href = (patch: { hechas?: string; asignadas?: string }) => {
    const sp = new URLSearchParams();
    const next = { hechas: params.hechas ?? "", asignadas: params.asignadas ?? "", ...patch };
    for (const [k, v] of Object.entries(next)) if (v) sp.set(k, v);
    const q = sp.toString();
    return `/admin/users/${userId}${q ? `?${q}` : ""}`;
  };
  if (role === "CLIENT") {
    if (!clientId) return null;
    return <AdminQuotesCard title="Cotizaciones de su empresa (Cotizador)" testId="user-client-quotes" where={{ client: { linkedClientId: clientId } }} status={parseQuoteFilter(params.hechas)} filterHref={(s) => href({ hechas: s })} />;
  }
  return (
    <div className="space-y-4">
      <AdminQuotesCard
        title="Cotizaciones que hizo (Cotizador)"
        testId="user-made-quotes"
        where={{ OR: [{ createdById: userId }, { createdById: null, ownerId: userId }] }}
        status={parseQuoteFilter(params.hechas)}
        filterHref={(s) => href({ hechas: s })}
      />
      <AdminQuotesCard
        title="Asignadas a él (Cotizador)"
        testId="user-assigned-quotes"
        where={{ ownerId: userId }}
        status={parseQuoteFilter(params.asignadas)}
        filterHref={(s) => href({ asignadas: s })}
      />
    </div>
  );
}
