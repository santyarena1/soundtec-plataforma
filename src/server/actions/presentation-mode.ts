"use server";

import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { consumeRateLimit } from "@/lib/rate-limit";
import {
  PRESENTATION_COOKIE,
  PRESENTATION_EXIT_ATTEMPTS,
  PRESENTATION_EXIT_WINDOW_MS,
  PRESENTATION_MAX_AGE,
  encodePresentationCookie,
  isValidPin,
  pinChoiceError,
} from "@/lib/presentation-mode";
import { getPresentationMode } from "@/lib/presentation-mode-server";

type Result = { ok: true } | { ok: false; error: string };

/**
 * «Ocultar precios para mostrar a tus clientes»: traba este navegador en el
 * catálogo sin precios ni marca, hasta que se ponga el PIN elegido.
 */
export async function enablePresentationMode(pin: string, repeat: string): Promise<Result> {
  const user = await requireUser();
  const error = pinChoiceError(String(pin ?? ""), String(repeat ?? ""));
  if (error) return { ok: false, error };
  const pinHash = await bcrypt.hash(pin, 10);
  cookies().set(PRESENTATION_COOKIE, encodePresentationCookie({ userId: user.id, pinHash }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: PRESENTATION_MAX_AGE,
  });
  return { ok: true };
}

/**
 * Sale del modo con el PIN de 4 números o, si se lo olvidó, con la contraseña
 * de la cuenta que lo prendió. No pide sesión: si se cerró, el PIN igual sirve.
 */
export async function disablePresentationMode(secret: string): Promise<Result> {
  const state = getPresentationMode();
  if (!state) {
    cookies().delete(PRESENTATION_COOKIE);
    return { ok: true };
  }
  const limit = await consumeRateLimit(`presentation-exit:${state.userId}`, PRESENTATION_EXIT_ATTEMPTS, PRESENTATION_EXIT_WINDOW_MS);
  if (!limit.ok) return { ok: false, error: "Demasiados intentos. Esperá 15 minutos y probá de nuevo." };
  const value = String(secret ?? "").trim();
  if (!value) return { ok: false, error: "Escribí el PIN." };
  const matches = isValidPin(value)
    ? await bcrypt.compare(value, state.pinHash)
    : await passwordMatches(state.userId, String(secret ?? ""));
  if (!matches) return { ok: false, error: isValidPin(value) ? "El PIN no es correcto." : "La contraseña no es correcta." };
  cookies().delete(PRESENTATION_COOKIE);
  return { ok: true };
}

async function passwordMatches(userId: string, password: string): Promise<boolean> {
  if (!password) return false;
  const row = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  return Boolean(row?.passwordHash) && (await bcrypt.compare(password, row!.passwordHash));
}
