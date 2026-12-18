"use server";

import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hashActivationToken } from "@/lib/expo/activation-token";
import { passwordProblem } from "@/lib/passwords";
import { CLIENT_PAUSED_MESSAGE, isClientAccessPaused } from "@/lib/client-access";
import { headers } from "next/headers";
import { clientIp } from "@/services/ai-assistant/rate-limit";
import { acceptedTerms, TERMS_REQUIRED_MESSAGE, TERMS_VERSION } from "@/lib/terms";

const schema = z
  .object({ token: z.string().min(20), password: z.string().max(200), confirm: z.string() })
  .refine((v) => v.password === v.confirm, { message: "Las contraseñas no coinciden", path: ["confirm"] })
  .superRefine((v, ctx) => {
    const problem = passwordProblem(v.password);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem, path: ["password"] });
  });

const INVALID_LINK = "El link venció o ya se usó. Pedinos uno nuevo.";

class TokenUnavailableError extends Error {}
class ClientPausedError extends Error {}

export async function activateAccount(formData: FormData): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!acceptedTerms(formData.get("acceptTerms"))) return { ok: false, error: TERMS_REQUIRED_MESSAGE };
  formData.delete("acceptTerms");
  const requestIp = clientIp(await headers());
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisá los datos" };
  const tokenHash = hashActivationToken(parsed.data.token);
  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  try {
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      // Marca el token como usado solo si sigue vigente: dos envíos simultáneos no pueden usarlo dos veces.
      const claimed = await tx.accountActivationToken.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count === 0) throw new TokenUnavailableError();
      const row = await tx.accountActivationToken.findUniqueOrThrow({
        where: { tokenHash },
        select: { userId: true, user: { select: { role: true, client: { select: { isActive: true } } } } },
      });
      // Empresa pausada: no se activa (y el link sigue sin usar por si la reactivan).
      if (isClientAccessPaused(row.user)) throw new ClientPausedError();
      await tx.user.update({
        where: { id: row.userId },
        data: {
          passwordHash,
          isActive: true,
          mustChangePassword: false,
          passwordChangedAt: now,
          sessionVersion: { increment: 1 },
          termsAcceptedAt: now,
          termsVersion: TERMS_VERSION,
          termsAcceptedIp: requestIp ?? null,
        },
      });
    });
  } catch (error) {
    if (error instanceof TokenUnavailableError) return { ok: false, error: INVALID_LINK };
    if (error instanceof ClientPausedError) return { ok: false, error: CLIENT_PAUSED_MESSAGE };
    console.error("[activar] no se pudo activar la cuenta", error);
    return { ok: false, error: "No pudimos activar la cuenta. Probá de nuevo en unos minutos." };
  }
  return { ok: true };
}
