"use server";

import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { Prisma, type AccountRequest } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { appUrl } from "@/lib/app-url";
import { consumeRateLimit } from "@/lib/rate-limit";
import { clientIp, hashIp } from "@/services/ai-assistant/rate-limit";
import { z } from "zod";
import { ACTIVITY_OPTIONS, accountRequestSchema } from "@/lib/expo/account-request-schema";
import { ACTIVATION_TTL_MS, createActivationToken } from "@/lib/expo/activation-token";
import { cuitVariants, formatCuit, isValidCuit, normalizeCuit } from "@/lib/expo/cuit";
import { LEAD_COOKIE, QR_COOKIE, VISITOR_COOKIE } from "@/lib/expo/visitor-cookies";
import { findLiveQr, recordVisit } from "@/server/expo/visits";
import { accountApprovedMail, accountRejectedMail, accountRequestNotice, accountRequestReceivedMail } from "@/lib/mail/transactional/messages";
import { getTransactionalSettings } from "@/lib/mail/transactional/settings";
import { notifyTeam, sendRendered } from "@/server/mail/transactional";
import { requireStaff } from "@/lib/auth-helpers";
import { acceptedTerms, TERMS_REQUIRED_MESSAGE, TERMS_VERSION } from "@/lib/terms";
import { clientDiscountSchema, discountTargetNames, replaceClientDiscounts, type ClientDiscountInput } from "@/server/clients/conditions";
import { FULL_PORTAL_ACCESS, validatePortalAccess, type PortalAccess } from "@/lib/portal-access";
import { savePortalAccess, loadClientPortalAccessSummary } from "@/server/portal-access-admin";
import { validateRubroIds } from "@/server/categories/rubros";
import { isPanelRole } from "@/lib/permissions";
import { canAccessClient } from "@/server/clients/access";

export type FieldErrors = Partial<Record<string, string>>;
export type SubmitResult = { ok: true } | { ok: false; error: string; fieldErrors?: FieldErrors };

const WINDOW_MS = 60 * 60 * 1000;

export async function submitAccountRequest(formData: FormData): Promise<SubmitResult> {
  if (String(formData.get("hp") ?? "")) return { ok: true }; // honeypot: se descarta en silencio
  if (!acceptedTerms(formData.get("acceptTerms"))) {
    return { ok: false, error: TERMS_REQUIRED_MESSAGE, fieldErrors: { acceptTerms: TERMS_REQUIRED_MESSAGE } };
  }
  formData.delete("acceptTerms");
  const parsed = accountRequestSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const fieldErrors: FieldErrors = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { ok: false, error: "Revisá los campos marcados", fieldErrors };
  }
  const data = parsed.data;

  const requestIp = clientIp(await headers());
  const ipHash = hashIp(requestIp);
  const byIp = await consumeRateLimit(`acct:ip:${ipHash}`, 10, WINDOW_MS);
  const byMail = await consumeRateLimit(`acct:mail:${data.email}`, 3, WINDOW_MS);
  if (!byIp.ok || !byMail.ok) return { ok: false, error: "Ya recibimos tu pedido. Si necesitás algo más, escribinos." };

  // Ese mail ya entra al portal: no tiene sentido otra solicitud (el admin no podría aprobarla).
  if (await prisma.user.findUnique({ where: { email: data.email }, select: { id: true } })) {
    return { ok: false, error: "Ese mail ya tiene cuenta. Ingresá con tu clave; si no la recordás, escribinos.", fieldErrors: { email: "Ya tiene cuenta" } };
  }
  // Doble envío: la solicitud ya está en revisión, no se duplica ni se vuelve a avisar.
  if (await prisma.accountRequest.findFirst({ where: { email: data.email, status: "PENDING" }, select: { id: true } })) return { ok: true };

  const store = await cookies();
  const visitorId = store.get(VISITOR_COOKIE)?.value;
  // Solo se atribuye al QR si su evento está vigente.
  const qr = await findLiveQr(store.get(QR_COOKIE)?.value).catch(() => null);

  await prisma.accountRequest.create({
    data: {
      ...data,
      termsAcceptedAt: new Date(),
      termsVersion: TERMS_VERSION,
      termsAcceptedIp: requestIp ?? null,
      leadId: store.get(LEAD_COOKIE)?.value ?? null,
      qrId: qr?.id ?? null,
      visitorId: visitorId ?? null,
    },
  });
  await recordVisit({ visitorId, qrId: qr?.id, type: "ACCOUNT_REQUEST" });
  await notifyAdmins(data).catch((error) => console.error("[cuentas] no se pudo avisar la solicitud", error));
  await confirmToApplicant(data).catch((error) => console.error("[cuentas] no se pudo confirmar la solicitud", error));
  return { ok: true };
}

type NotifyData = Pick<AccountRequest, "fullName" | "company" | "cuit" | "email" | "phone" | "activity"> & { activityOther?: string | null };

async function notifyAdmins(data: NotifyData, requestedBy?: string | null): Promise<void> {
  const activity = `${data.activity}${data.activityOther ? ` (${data.activityOther})` : ""}`;
  await notifyTeam("account_request", (portalUrl) => accountRequestNotice({ ...data, cuit: formatCuit(data.cuit), activity, requestedBy }, portalUrl));
}

/** «Recibimos tu solicitud» al que la pidió desde la web (se puede apagar en Configuración › Correo). */
async function confirmToApplicant(data: NotifyData): Promise<void> {
  const settings = await getTransactionalSettings();
  if (!settings.clientToggles.account_request_received) return;
  await sendRendered("account_request_received", data.email, (portalUrl) => accountRequestReceivedMail({ name: data.fullName, company: data.company }, portalUrl));
}

export type ApproveResult =
  | { ok: true; activationUrl: string; mailSent: boolean; linkedExistingClient: boolean; clientName: string; clientId: string; accessSummary: string }
  | { ok: false; error: string };

export type LinkResult = { ok: true; activationUrl: string; mailSent?: boolean } | { ok: false; error: string };

/** El error que se muestra al admin cuando otra acción ya resolvió la solicitud. */
class AlreadyReviewedError extends Error {}

const ALREADY_REVIEWED = "La solicitud ya fue revisada.";

/**
 * Crea (o reutiliza por CUIT) el cliente, el contacto, el usuario sin
 * contraseña usable y el token. Marca la solicitud solo si sigue PENDING.
 */
async function createAccountFor(
  tx: Prisma.TransactionClient,
  req: AccountRequest,
  reviewerId: string,
  tokenHash: string,
  passwordHash: string,
  options: ResolvedApproveOptions
): Promise<{ clientName: string; linkedExistingClient: boolean; clientId: string }> {
  const marked = await tx.accountRequest.updateMany({
    where: { id: req.id, status: "PENDING" },
    data: { status: "APPROVED", reviewedById: reviewerId, reviewedAt: new Date() },
  });
  if (marked.count === 0) throw new AlreadyReviewedError();

  // Empresa elegida por el admin, o la que ya tiene ese CUIT.
  const existing = options.linkClientId
    ? await tx.client.findUnique({ where: { id: options.linkClientId }, select: { id: true, companyName: true } })
    : await tx.client.findFirst({ where: { taxId: { in: cuitVariants(req.cuit) } }, select: { id: true, companyName: true } });
  if (options.linkClientId && !existing) throw new ApproveInputError("La empresa elegida ya no existe. Recargá la página.");
  const [city, ...rest] = (req.location ?? "").split(",").map((s) => s.trim());
  const client =
    existing ??
    (await tx.client.create({
      data: {
        companyName: req.company,
        contactName: req.fullName,
        email: req.email,
        phone: req.phone,
        taxId: req.cuit,
        website: req.website,
        city: city || null,
        province: rest.join(", ") || null,
        segment: req.activity === "Otra" ? req.activityOther : req.activity,
        source: req.origin === "staff" ? "Alta pedida por el equipo" : "Solicitud web",
        notes: [req.comment, req.staffNote ? `Nota del vendedor: ${req.staffNote}` : null].filter(Boolean).join("\n\n") || null,
        // Responsable: el que eligió el admin o, si no, el vendedor que pidió el alta.
        ownerId: options.ownerId ?? req.requestedById ?? null,
        paymentTerms: options.paymentTerms,
        lastActivityAt: new Date(),
      },
      select: { id: true, companyName: true },
    }));
  // Empresa nueva: descuentos y «qué puede ver y usar» elegidos al aprobar. Una existente conserva los suyos.
  if (!existing) {
    if (options.discounts.length) await replaceClientDiscounts(tx, client.id, client.companyName, options.discounts, options.discountNames);
    await savePortalAccess(tx, { clientId: client.id, access: options.portalAccess, actorId: reviewerId, reason: "Alta aprobada: qué puede ver y usar en el portal" });
  }
  await tx.clientContact.create({
    data: { clientId: client.id, name: req.fullName, email: req.email, phone: req.phone, isPrimary: !existing },
  });
  const user = await tx.user.create({
    data: {
      name: req.fullName, email: req.email, phone: req.phone, passwordHash,
      role: "CLIENT", clientId: client.id, companyName: client.companyName,
    },
  });
  await tx.accountActivationToken.create({
    data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + ACTIVATION_TTL_MS) },
  });
  await tx.accountRequest.update({ where: { id: req.id }, data: { createdClientId: client.id, createdUserId: user.id } });
  return { clientName: client.companyName, linkedExistingClient: !!existing, clientId: client.id };
}

/** Manda el mail de activación. Nunca tira: si falla, el admin usa el link. */
async function sendActivationMail(to: string, name: string, company: string, activationUrl: string): Promise<boolean> {
  try {
    const mail = await sendRendered("account_approved", to, (portalUrl) => accountApprovedMail({ name, company, url: activationUrl }, portalUrl));
    return mail.sent;
  } catch (error) {
    console.error("[cuentas] no se pudo enviar el mail de activación", error);
    return false;
  }
}

function friendlyApproveError(error: unknown): string {
  if (error instanceof AlreadyReviewedError) return ALREADY_REVIEWED;
  if (error instanceof ApproveInputError) return error.message;
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    const target = String((error.meta as { target?: unknown } | undefined)?.target ?? "");
    if (target.includes("email")) return "Ya existe un usuario con ese mail";
  }
  console.error("[cuentas] no se pudo aprobar la solicitud", error);
  return "No se pudo aprobar la solicitud. Probá de nuevo.";
}

/** Un dato del paso «Aprobar» que no sirve (empresa borrada, vendedor inexistente…). */
class ApproveInputError extends Error {}

/**
 * Lo que se configura al aprobar. Todo opcional: sin nada, se crea la empresa
 * (o se vincula por CUIT) sin restricciones ni descuentos, como siempre.
 */
export type ApproveOptions = {
  /** Atajo viejo: descuento general en %. */
  discountPercent?: number | null;
  /** Vincular a esta empresa en vez de crear una (o buscar por CUIT). */
  linkClientId?: string | null;
  discounts?: Array<{ target: "ALL" | "BRAND" | "CATEGORY"; targetId?: string | null; percent: number }>;
  paymentTerms?: string | null;
  ownerId?: string | null;
  /** «Qué puede ver y usar» (ver lib/portal-access). Sin dato = sin restricciones. */
  portalAccess?: unknown;
};

type ResolvedApproveOptions = {
  linkClientId: string | null;
  discounts: ClientDiscountInput[];
  discountNames: { brands: Map<string, string>; categories: Map<string, string> };
  paymentTerms: string | null;
  ownerId: string | null;
  portalAccess: PortalAccess;
};

/** Valida lo que llega del paso «Aprobar». Error legible para el admin. */
async function resolveApproveOptions(options: ApproveOptions): Promise<ResolvedApproveOptions | { error: string }> {
  const legacy =
    options.discountPercent != null && Number.isFinite(options.discountPercent) && options.discountPercent > 0
      ? [{ target: "ALL" as const, targetId: null, percent: Math.min(90, options.discountPercent) }]
      : [];
  const rawDiscounts = options.discounts ?? legacy;
  const discounts: ClientDiscountInput[] = [];
  for (const raw of rawDiscounts.slice(0, 30)) {
    const parsed = clientDiscountSchema.safeParse({ ...raw, targetId: raw.targetId ?? null });
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Revisá los descuentos." };
    if (parsed.data.target !== "ALL" && !parsed.data.targetId) return { error: "Elegí la marca o el rubro de cada descuento." };
    discounts.push(parsed.data);
  }
  const rubros = await validateRubroIds(prisma, discounts.filter((d) => d.target === "CATEGORY" && d.targetId).map((d) => d.targetId!));
  if (!rubros.ok) return { error: rubros.error };
  let portalAccess: PortalAccess = FULL_PORTAL_ACCESS;
  if (options.portalAccess != null) {
    const access = validatePortalAccess(options.portalAccess);
    if (!access.ok) return { error: access.error };
    portalAccess = access.access;
  }
  const ownerId = options.ownerId?.trim() || null;
  if (ownerId) {
    const owner = await prisma.user.findUnique({ where: { id: ownerId }, select: { role: true, isActive: true } });
    if (!owner || !owner.isActive || !isPanelRole(owner.role)) return { error: "El vendedor elegido no está activo." };
  }
  return {
    linkClientId: options.linkClientId?.trim() || null,
    discounts,
    discountNames: await discountTargetNames(discounts),
    paymentTerms: options.paymentTerms?.trim().slice(0, 200) || null,
    ownerId,
    portalAccess,
  };
}

/** Aprobar: crea Client (o vincula el existente por CUIT) + contacto + User + token de activación. */
export async function approveAccountRequest(id: string, options: ApproveOptions = {}): Promise<ApproveResult> {
  const staff = await requireStaff("account_requests.review");
  const { user: reviewer } = staff;
  const resolved = await resolveApproveOptions(options);
  if ("error" in resolved) return { ok: false, error: resolved.error };
  // Sumarlo a una empresa existente: solo a una que quien aprueba puede ver (los vendedores, las suyas).
  if (resolved.linkClientId && !(await canAccessClient(staff, resolved.linkClientId))) {
    return { ok: false, error: "Esa empresa está a cargo de otra persona." };
  }
  let result: { clientName: string; linkedExistingClient: boolean; clientId: string };
  let req: AccountRequest | null = null;
  let token: string;
  try {
    req = await prisma.accountRequest.findUnique({ where: { id } });
    if (!req || req.status !== "PENDING") return { ok: false, error: ALREADY_REVIEWED };
    const existingUser = await prisma.user.findUnique({ where: { email: req.email }, select: { id: true } });
    if (existingUser) return { ok: false, error: "Ya existe un usuario con ese mail" };
    const activation = createActivationToken();
    token = activation.token;
    const unusablePassword = await bcrypt.hash(randomBytes(32).toString("hex"), 12);
    const current = req;
    // Con restricciones y descuentos son más escrituras: margen de tiempo para la base remota.
    result = await prisma.$transaction((tx) => createAccountFor(tx, current, reviewer.id, activation.tokenHash, unusablePassword, resolved), { timeout: 20_000, maxWait: 10_000 });
  } catch (error) {
    return { ok: false, error: friendlyApproveError(error) };
  }

  const activationUrl = `${appUrl()}/activar/${token}`;
  const mailSent = await sendActivationMail(req.email, req.fullName, result.clientName, activationUrl);
  revalidatePath("/admin/account-requests");
  revalidatePath("/admin/clients");
  const { summary: accessSummary } = await loadClientPortalAccessSummary(result.clientId).catch(() => ({ summary: "" }));
  return { ok: true, activationUrl, mailSent, ...result, accessSummary };
}

/**
 * Nuevo link de activación para una solicitud aprobada (por si se perdió el
 * anterior o venció). Invalida los links sin usar de ese usuario.
 */
export async function regenerateActivationLink(requestId: string): Promise<LinkResult> {
  await requireStaff("account_requests.review");
  try {
    const req = await prisma.accountRequest.findUnique({ where: { id: requestId }, select: { status: true, createdUserId: true, email: true, fullName: true, company: true } });
    if (!req || req.status !== "APPROVED" || !req.createdUserId) return { ok: false, error: "La solicitud no está aprobada." };
    const userId = req.createdUserId;
    const used = await prisma.accountActivationToken.findFirst({ where: { userId, usedAt: { not: null } }, select: { id: true } });
    if (used) return { ok: false, error: "El cliente ya activó su cuenta" };
    const { token, tokenHash } = createActivationToken();
    await prisma.$transaction([
      prisma.accountActivationToken.deleteMany({ where: { userId, usedAt: null } }),
      prisma.accountActivationToken.create({ data: { userId, tokenHash, expiresAt: new Date(Date.now() + ACTIVATION_TTL_MS) } }),
    ]);
    const activationUrl = `${appUrl()}/activar/${token}`;
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true, companyName: true } });
    const mailSent = await sendActivationMail(user?.email ?? req.email, user?.name ?? req.fullName, user?.companyName ?? req.company, activationUrl);
    return { ok: true, activationUrl, mailSent };
  } catch (error) {
    console.error("[cuentas] no se pudo regenerar el link de activación", error);
    return { ok: false, error: "No se pudo generar el link. Probá de nuevo." };
  }
}

/** Aviso cordial al solicitante (sin el motivo interno). Apagado por defecto: se prende en Configuración › Correo. */
async function notifyRejection(id: string): Promise<void> {
  const settings = await getTransactionalSettings();
  if (!settings.clientToggles.account_rejected) return;
  const req = await prisma.accountRequest.findUnique({ where: { id }, select: { email: true, fullName: true, company: true } });
  if (!req) return;
  await sendRendered("account_rejected", req.email, (portalUrl) => accountRejectedMail({ name: req.fullName, company: req.company }, portalUrl));
}

export async function rejectAccountRequest(id: string, reason: string): Promise<{ ok: boolean; error?: string }> {
  const { user: reviewer } = await requireStaff("account_requests.review");
  const clean = reason.trim();
  if (clean.length < 3) return { ok: false, error: "Indicá el motivo." };
  try {
    const updated = await prisma.accountRequest.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "REJECTED", rejectionReason: clean.slice(0, 500), reviewedById: reviewer.id, reviewedAt: new Date() },
    });
    if (!updated.count) return { ok: false, error: ALREADY_REVIEWED };
  } catch (error) {
    console.error("[cuentas] no se pudo rechazar la solicitud", error);
    return { ok: false, error: "No se pudo rechazar la solicitud. Probá de nuevo." };
  }
  await notifyRejection(id).catch((error) => console.error("[cuentas] no se pudo avisar el rechazo", error));
  revalidatePath("/admin/account-requests");
  return { ok: true };
}

const staffRequestSchema = z.object({
  company: z.string().trim().min(2, "Ingresá la empresa").max(200),
  cuit: z.string().trim().refine(isValidCuit, "CUIT inválido").transform(normalizeCuit),
  fullName: z.string().trim().min(3, "Ingresá nombre y apellido del contacto").max(160),
  email: z.string().trim().toLowerCase().email("Mail inválido").max(200),
  phone: z.string().trim().min(6, "Ingresá un teléfono").max(60),
  activity: z.enum(ACTIVITY_OPTIONS, { errorMap: () => ({ message: "Elegí la actividad" }) }),
  activityOther: z.string().trim().max(120).optional().nullable(),
  location: z.string().trim().max(160).optional().nullable(),
  website: z.string().trim().max(200).optional().nullable(),
  comment: z.string().trim().max(2000).optional().nullable(),
  proposedDiscountPercent: z.number().min(0).max(90).nullable().optional(),
  staffNote: z.string().trim().max(2000).optional().nullable(),
});

export type StaffAccountRequestInput = z.input<typeof staffRequestSchema>;

/**
 * Un vendedor pide el alta de una empresa nueva para un cliente suyo. Queda
 * pendiente hasta que un admin la aprueba (ahí se crea el cliente, a cargo
 * del vendedor, y la persona recibe su acceso al portal).
 */
export async function submitStaffAccountRequest(input: StaffAccountRequestInput): Promise<SubmitResult> {
  const { user } = await requireStaff("account_requests.create");
  const parsed = staffRequestSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: FieldErrors = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisá los campos", fieldErrors };
  }
  const data = parsed.data;
  if (data.activity === "Otra" && !data.activityOther) return { ok: false, error: "Contanos a qué se dedica la empresa", fieldErrors: { activityOther: "Requerido" } };
  if (await prisma.user.findUnique({ where: { email: data.email }, select: { id: true } })) {
    return { ok: false, error: "Ya existe un usuario con ese mail.", fieldErrors: { email: "Ya existe" } };
  }
  const pending = await prisma.accountRequest.findFirst({ where: { status: "PENDING", OR: [{ email: data.email }, { cuit: data.cuit }] }, select: { id: true } });
  if (pending) return { ok: false, error: "Ya hay una solicitud pendiente para esa empresa o ese mail." };

  await prisma.accountRequest.create({
    data: {
      company: data.company,
      cuit: data.cuit,
      fullName: data.fullName,
      email: data.email,
      phone: data.phone,
      activity: data.activity,
      activityOther: data.activityOther || null,
      location: data.location || null,
      website: data.website || null,
      comment: data.comment || null,
      origin: "staff",
      requestedById: user.id,
      proposedDiscountPercent: data.proposedDiscountPercent ?? null,
      staffNote: data.staffNote || null,
    },
  });
  await notifyAdmins({ ...data, activityOther: data.activityOther ?? null }, user.name ?? user.email).catch((error) => console.error("[cuentas] no se pudo avisar la solicitud", error));
  revalidatePath("/admin/account-requests");
  return { ok: true };
}
