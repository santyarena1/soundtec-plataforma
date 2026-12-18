/**
 * Textos de cada mail del portal. Puros: reciben los datos y la URL del
 * portal, devuelven asunto + HTML + texto plano.
 */
import { SOUNDTEC_PHONE, SOUNDTEC_SALES_EMAIL } from "@/lib/company-contact";
import { ACTIVATION_TTL_HOURS } from "@/lib/expo/activation-ttl";
import { renderTransactional, type MailDetail, type RenderedMail } from "./template";

const firstName = (name: string | null | undefined) => String(name ?? "").trim().split(/\s+/)[0] || "";
const hello = (name: string | null | undefined) => (firstName(name) ? `Hola ${firstName(name)},` : "Hola,");

export function formatArDateTime(date: Date): string {
  return new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", dateStyle: "long", timeStyle: "short" }).format(date);
}

const CONTACT_LINE = `Si tenés dudas, respondé este mail o llamanos al ${SOUNDTEC_PHONE}.`;
const TTL = `${ACTIVATION_TTL_HOURS} horas`;
const PORTAL_NAME = "PORTAL DE CLIENTES DE SOUNDTEC";

/** Condiciones de uso del portal (textos de la gerencia comercial, 15/12). */
export const PORTAL_TEAM_USERS = "Podés solicitar un usuario individual para cada integrante de tu equipo comercial.";
export const PORTAL_PERSONAL_ACCESS =
  "El acceso al portal es personal y exclusivo para uso comercial de tu empresa en sus operaciones con SOUNDTEC. No está permitido compartir usuarios, contraseñas ni brindar acceso a terceros. El incumplimiento de estas condiciones implicará la baja del acceso al portal.";

/** Remitente visible de los mails a clientes. */
export { CLIENT_FROM_NAME } from "./envelope";

// ── Mails a clientes y usuarios ──────────────────────────────────────────────

export function accessInviteMail(input: { name: string; url: string; kind: "staff" | "portal" }, portalUrl: string): RenderedMail {
  if (input.kind === "staff") {
    return renderTransactional(
      {
        subject: "SOUNDTEC | Tu usuario en el panel interno",
        kicker: "Acceso al panel",
        title: "Ya tenés usuario en el panel",
        paragraphs: [hello(input.name), "Te dimos un usuario en el panel interno de SOUNDTEC. Para entrar, creá tu contraseña desde el botón."],
        button: { label: "Crear mi contraseña", url: input.url, fallback: "Si el botón no funciona, copiá el enlace de activación en tu navegador:" },
        afterButton: [`El enlace de activación es personal y tenés hasta ${TTL} para crear tu contraseña.`],
        note: "Si no esperabas este mail, ignoralo: sin crear la contraseña nadie puede entrar con tu usuario.",
      },
      portalUrl
    );
  }
  return renderTransactional(
    {
      subject: "SOUNDTEC | Tu acceso al portal de clientes",
      kicker: "Acceso al portal",
      title: "Ya tenés acceso al portal",
      paragraphs: [
        hello(input.name),
        `Te dimos acceso al ${PORTAL_NAME}. Ya podés crear tu contraseña y comenzar a consultar nuestro catálogo, disponibilidad de productos y precios de lista, sobre los cuales deberás aplicar los descuentos otorgados por tu ejecutivo de cuentas.`,
      ],
      button: { label: "Crear mi contraseña", url: input.url, fallback: "Si el botón no funciona, copiá el enlace de activación en tu navegador:" },
      afterButton: [`Recordá que el enlace de activación es personal y tenés hasta ${TTL} para crear tu contraseña. Una vez vencido ese plazo, deberás solicitar un nuevo enlace respondiendo a este mail.`],
      box: { title: "Condiciones de uso del portal", paragraphs: [PORTAL_TEAM_USERS, PORTAL_PERSONAL_ACCESS] },
      closing: `Si tenés alguna consulta o necesitás asistencia, podés responder este mail o comunicarte con nuestro equipo comercial al ${SOUNDTEC_PHONE}.`,
    },
    portalUrl
  );
}

export function accountApprovedMail(input: { name: string; company: string; url: string }, portalUrl: string): RenderedMail {
  return renderTransactional(
    {
      subject: "PORTAL SOUNDTEC | APROBAMOS TU CUENTA",
      kicker: "Cuenta aprobada",
      title: "¡Tu cuenta ya está lista!",
      preheader: `Te confirmamos que la cuenta de ${input.company} fue aprobada. Creá tu contraseña para empezar.`,
      paragraphs: [
        hello(input.name),
        `Te confirmamos que la cuenta de ${input.company} fue aprobada en el ${PORTAL_NAME}.`,
        "Ya podés crear tu contraseña y comenzar a consultar nuestro catálogo, disponibilidad de productos y precios de lista, sobre los cuales deberás aplicar los descuentos otorgados por tu ejecutivo de cuentas.",
      ],
      button: { label: "Crear mi contraseña", url: input.url, fallback: "Si el botón no funciona, copiá el enlace de activación en tu navegador:" },
      afterButton: [`Recordá que el enlace de activación es personal y tenés hasta ${TTL} para crear tu contraseña. Una vez vencido ese plazo, deberás solicitar un nuevo enlace respondiendo a este mail.`],
      box: { title: "Condiciones de uso del portal", paragraphs: [PORTAL_TEAM_USERS, PORTAL_PERSONAL_ACCESS] },
      closing: `Si tenés alguna consulta o necesitás asistencia, podés responder este mail o comunicarte con nuestro equipo comercial al ${SOUNDTEC_PHONE}.`,
    },
    portalUrl
  );
}

export function accountRequestReceivedMail(input: { name: string; company: string }, portalUrl: string): RenderedMail {
  return renderTransactional(
    {
      subject: "SOUNDTEC | Solicitud de alta de cuenta recibida",
      kicker: "Solicitud recibida",
      title: "Estamos revisando tu solicitud",
      preheader: `Recibimos tu solicitud de apertura de cuenta para ${input.company}. Te avisamos por mail cuando esté aprobada.`,
      paragraphs: [
        hello(input.name),
        `Recibimos tu solicitud de apertura de cuenta para ${input.company} en el ${PORTAL_NAME}.`,
        "Nuestro equipo comercial la está revisando y, una vez aprobada, recibirás un mail con el enlace para crear tu contraseña y comenzar a utilizar el portal.",
      ],
      box: { paragraphs: ["Recordá que podés solicitar un usuario individual para cada integrante de tu equipo comercial.", PORTAL_PERSONAL_ACCESS] },
      closing: `Si necesitás corregir algún dato o tenés alguna consulta, podés responder este mail o comunicarte con nosotros al ${SOUNDTEC_PHONE}.`,
    },
    portalUrl
  );
}

export function accountRejectedMail(input: { name: string; company: string }, portalUrl: string): RenderedMail {
  return renderTransactional(
    {
      subject: "SOUNDTEC | Sobre tu solicitud de cuenta",
      kicker: "Solicitud de cuenta",
      title: "Por ahora no pudimos aprobar la cuenta",
      paragraphs: [
        hello(input.name),
        `Revisamos la solicitud de cuenta para ${input.company} en el ${PORTAL_NAME} y por ahora no la pudimos aprobar.`,
        `Si querés contarnos más sobre tu empresa o creés que hubo un error, respondé este mail o escribinos a ${SOUNDTEC_SALES_EMAIL}.`,
      ],
      closing: `También podés comunicarte con nuestro equipo comercial al ${SOUNDTEC_PHONE}.`,
    },
    portalUrl
  );
}

export const PASSWORD_RESET_MINUTES = 60;

export function passwordResetMail(input: { name: string; email: string; url: string; twoFactor: boolean }, portalUrl: string): RenderedMail {
  const paragraphs = [
    hello(input.name),
    `Recibimos un pedido para restablecer la contraseña de tu cuenta (${input.email}) en el ${PORTAL_NAME}.`,
    "Elegí una nueva desde el botón. El enlace sirve una sola vez y vence en 1 hora.",
  ];
  if (input.twoFactor) paragraphs.push("Tu cuenta tiene verificación en dos pasos: después de cambiar la clave, al ingresar te vamos a seguir pidiendo el código de tu app.");
  return renderTransactional(
    {
      subject: "SOUNDTEC | Restablecé tu contraseña",
      kicker: "Recuperar acceso",
      title: "Elegí una contraseña nueva",
      paragraphs,
      button: { label: "Elegir contraseña nueva", url: input.url },
      box: { paragraphs: ["Si no lo pediste vos, ignorá este mail: tu contraseña sigue igual y nadie puede cambiarla sin este enlace."] },
      closing: CONTACT_LINE,
    },
    portalUrl
  );
}

export function passwordChangedMail(input: { name: string; email: string; when: Date }, portalUrl: string): RenderedMail {
  return renderTransactional(
    {
      subject: "SOUNDTEC | Cambiaste tu contraseña",
      kicker: "Seguridad de tu cuenta",
      title: "Tu contraseña se cambió",
      paragraphs: [
        hello(input.name),
        `La contraseña de tu cuenta (${input.email}) en el ${PORTAL_NAME} se cambió el ${formatArDateTime(input.when)} desde el enlace de recuperación.`,
        "Por seguridad cerramos las sesiones que estaban abiertas en otros dispositivos.",
      ],
      box: { paragraphs: [`Si no fuiste vos, escribinos ya a ${SOUNDTEC_SALES_EMAIL} o llamanos al ${SOUNDTEC_PHONE}.`] },
    },
    portalUrl
  );
}

export function testMail(input: { sender: string; replyTo?: string; channel: string; when: Date }, portalUrl: string): RenderedMail {
  return renderTransactional(
    {
      subject: "SOUNDTEC | Prueba de correo del portal",
      kicker: "Prueba de envío",
      title: "El correo del portal funciona",
      paragraphs: [
        `Si estás leyendo esto, los mails del portal salen bien desde ${input.sender}.`,
        input.replyTo ? `Cuando un cliente responde, la respuesta va a ${input.replyTo}.` : `Cuando un cliente responde, la respuesta vuelve a ${input.sender}.`,
      ],
      details: [
        { label: "Canal", value: input.channel },
        { label: "Enviado", value: formatArDateTime(input.when) },
      ],
      note: "Lo mandaste desde Configuración › Correo. Revisá que no haya caído en spam.",
      internal: true,
    },
    portalUrl
  );
}

// ── Avisos internos al equipo ────────────────────────────────────────────────

function notice(input: { subject: string; title: string; lead: string; details: MailDetail[]; button: { label: string; url: string } }, portalUrl: string): RenderedMail {
  return renderTransactional({ subject: input.subject, kicker: "Aviso del portal", title: input.title, paragraphs: [input.lead], details: input.details, button: input.button, internal: true }, portalUrl);
}

export function accountRequestNotice(
  input: { fullName: string; company: string; cuit: string; email: string; phone: string; activity: string; requestedBy?: string | null },
  portalUrl: string
): RenderedMail {
  return notice(
    {
      subject: `Nueva solicitud de cuenta: ${input.company}`,
      title: `${input.company} pidió cuenta`,
      lead: input.requestedBy ? `${input.requestedBy} pidió el alta de una empresa nueva. Queda pendiente hasta que la apruebe un admin.` : "Llegó una solicitud de cuenta desde la web. Queda pendiente hasta que la revisen.",
      details: [
        { label: "Empresa", value: input.company },
        { label: "CUIT", value: input.cuit },
        { label: "Contacto", value: input.fullName },
        { label: "Mail", value: input.email },
        { label: "Teléfono", value: input.phone },
        { label: "Actividad", value: input.activity },
      ],
      button: { label: "Revisar solicitud", url: `${portalUrl}/admin/account-requests` },
    },
    portalUrl
  );
}

export function orderNotice(input: { id: string; client: string; user: string; items: number; description?: string | null }, portalUrl: string): RenderedMail {
  return notice(
    {
      subject: `Pedido nuevo de ${input.client} (${input.items} ${input.items === 1 ? "ítem" : "ítems"})`,
      title: `Pedido nuevo de ${input.client}`,
      lead: `${input.user} envió un pedido desde el portal.`,
      details: [
        { label: "Cliente", value: input.client },
        { label: "Lo envió", value: input.user },
        { label: "Ítems", value: String(input.items) },
        { label: "Descripción", value: (input.description ?? "").slice(0, 600) },
      ],
      button: { label: "Abrir el pedido", url: `${portalUrl}/admin/requests/${input.id}` },
    },
    portalUrl
  );
}

export function leadNotice(input: { name?: string | null; company?: string | null; email?: string | null; phone?: string | null; projectInfo?: string | null }, portalUrl: string): RenderedMail {
  const who = input.company || input.name || input.email || "un visitante";
  return notice(
    {
      subject: `Lead nuevo en Expo: ${who}`,
      title: `Lead nuevo: ${who}`,
      lead: "Un visitante dejó sus datos en el asistente de la Expo.",
      details: [
        { label: "Nombre", value: input.name ?? "" },
        { label: "Empresa", value: input.company ?? "" },
        { label: "Mail", value: input.email ?? "" },
        { label: "Teléfono", value: input.phone ?? "" },
        { label: "Proyecto", value: (input.projectInfo ?? "").slice(0, 600) },
      ],
      button: { label: "Ver leads", url: `${portalUrl}/admin/assistant/leads` },
    },
    portalUrl
  );
}

export function formResponseNotice(input: { formId: string; formTitle: string; answers: MailDetail[] }, portalUrl: string): RenderedMail {
  return notice(
    {
      subject: `Respuesta nueva: ${input.formTitle}`,
      title: input.formTitle,
      lead: "Llegó una respuesta nueva al formulario.",
      details: input.answers.slice(0, 12).map((a) => ({ label: a.label.slice(0, 80), value: a.value.slice(0, 400) })),
      button: { label: "Ver respuestas", url: `${portalUrl}/admin/forms/${input.formId}` },
    },
    portalUrl
  );
}

const PRIORITY_LABEL: Record<string, string> = { LOW: "Baja", MEDIUM: "Media", HIGH: "Alta", URGENT: "Urgente" };

export function ticketNotice(input: { title: string; priority: string; author: string; description: string }, portalUrl: string): RenderedMail {
  return notice(
    {
      subject: `Ticket nuevo (${PRIORITY_LABEL[input.priority] ?? input.priority}): ${input.title}`,
      title: input.title,
      lead: `${input.author} cargó un ticket.`,
      details: [
        { label: "Prioridad", value: PRIORITY_LABEL[input.priority] ?? input.priority },
        { label: "Detalle", value: input.description.slice(0, 1500) },
      ],
      button: { label: "Ver tickets", url: `${portalUrl}/admin/tickets` },
    },
    portalUrl
  );
}
