/** Validación de lo que llega del navegador al Cotizador (zod). */
import { z } from "zod";
import { isValidCuit } from "@/lib/expo/cuit";

const id = z.string().trim().min(1).max(64);
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const quickClientSchema = z
  .object({
    name: z.string().trim().min(2, "Poné el nombre del cliente.").max(160),
    whatsapp: optText(40),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(200)
      .optional()
      .nullable()
      .transform((v) => (v ? v : null))
      .refine((v) => !v || z.string().email().safeParse(v).success, "El mail no parece válido."),
    company: optText(160),
    taxId: optText(20).refine((v) => !v || isValidCuit(v), "El CUIT no es válido (revisá los 11 dígitos)."),
    notes: optText(1000),
    /** Lo guarda igual aunque se parezca a otro (el vendedor lo confirmó). */
    force: z.boolean().optional().default(false),
  })
  .refine((v) => Boolean(v.whatsapp || v.email), { message: "Poné un WhatsApp o un mail para poder mandarle la cotización.", path: ["whatsapp"] })
  .refine((v) => !v.whatsapp || v.whatsapp.replace(/\D/g, "").length >= 8, { message: "El WhatsApp tiene que tener el código de área y el número.", path: ["whatsapp"] });

export type QuickClientInput = z.input<typeof quickClientSchema>;

export const chooseClientSchema = z.union([
  z.object({ kind: z.literal("portal"), clientId: id }),
  z.object({ kind: z.literal("quick"), quickClientId: id }),
  z.object({ kind: z.literal("none") }),
]);
export type ChooseClientInput = z.infer<typeof chooseClientSchema>;

export const quantitySchema = z.object({ itemId: id, quantity: z.number().int().min(1, "La cantidad mínima es 1.").max(9999) });

export const itemNoteSchema = z.object({ itemId: id, note: optText(500) });

export const quoteDetailsSchema = z.object({
  quoteId: id,
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Elegí una fecha.")
    .optional()
    .nullable(),
  notes: optText(3000),
  terms: optText(5000),
});

export const discountRequestSchema = z.object({
  quoteId: id,
  /** null = toda la cotización. */
  itemId: id.nullable(),
  comment: z.string().trim().min(3, "Contá por qué pedís el descuento (ej. «compra 10 unidades»).").max(1000),
  /** A quién se lo pide (null = a cualquier administrador). */
  assigneeId: id.nullable().optional().transform((v) => v ?? null),
});

export const discountDecisionSchema = z.union([
  z.object({ requestId: id, decision: z.literal("approve"), mode: z.literal("percent"), percent: z.number().gt(0, "Poné un porcentaje.").lt(100, "Tiene que ser menos de 100 %."), note: optText(500) }),
  z.object({ requestId: id, decision: z.literal("approve"), mode: z.literal("price"), price: z.number().gt(0, "Poné el precio."), note: optText(500) }),
  z.object({ requestId: id, decision: z.literal("reject"), note: optText(500) }),
]);
export type DiscountDecisionInput = z.infer<typeof discountDecisionSchema>;

export const sendMailSchema = z.object({
  quoteId: id,
  to: z.string().trim().toLowerCase().email("Poné un mail válido.").max(200),
  message: optText(1500),
});

export const statusSchema = z.object({ quoteId: id, status: z.enum(["ACCEPTED", "NOT_ADVANCED", "ON_HOLD", "SENT"]) });

export const settingsSchema = z.object({
  nextNumber: z.number().int().min(1, "El número tiene que ser 1 o más.").max(9_999_999),
  validityDays: z.number().int().min(1, "Mínimo 1 día.").max(180, "Máximo 180 días."),
  terms: z.string().trim().max(5000),
});

const dateInput = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida.")
  .optional()
  .nullable()
  .or(z.literal(""))
  .transform((v) => (v ? v : null));

export const followUpSchema = z.object({
  quoteId: id,
  /** Cuándo se habló (vacío = ahora). */
  contactedAt: dateInput,
  channel: z.enum(["call", "whatsapp", "mail", "visit", "other"], { errorMap: () => ({ message: "Elegí por dónde hablaron." }) }),
  comment: z.string().trim().min(2, "Contá qué hablaron.").max(2000),
  nextContactAt: dateInput,
});
export type FollowUpInput = z.input<typeof followUpSchema>;

export const internalNoteSchema = z.object({ quoteId: id, body: z.string().trim().min(2, "Escribí la nota.").max(3000) });

export const assignSchema = z.object({ quoteId: id, userId: id, comment: optText(500) });

export const reviewRequestSchema = z.object({ quoteId: id, reviewerId: id, comment: z.string().trim().min(3, "Contá qué querés que revise.").max(1500) });

export const reviewAnswerSchema = z.object({
  reviewId: id,
  decision: z.enum(["REVIEWED", "RETURNED"]),
  response: optText(1500),
}).refine((v) => v.decision === "REVIEWED" || (v.response ?? "").length >= 3, { message: "Para devolverla, contá qué hay que cambiar.", path: ["response"] });
