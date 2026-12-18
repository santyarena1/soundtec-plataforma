"use server";

/**
 * Acciones de seguimiento y trabajo en equipo del Cotizador: recontactos,
 * notas internas, asignar, pedir y responder revisiones.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assignSchema, followUpSchema, internalNoteSchema, reviewAnswerSchema, reviewRequestSchema, type FollowUpInput } from "@/lib/cotizador/schemas";
import { runQuoter, type Result } from "@/server/cotizador/action-result";
import { addFollowUp, addInternalNote, answerReview, assignQuote, requestReview } from "@/server/cotizador/collab";

const refresh = (quoteId: string) => {
  revalidatePath("/portal/cotizaciones");
  revalidatePath(`/portal/cotizaciones/${quoteId}`);
};

export async function saveFollowUp(input: FollowUpInput): Promise<Result> {
  return runQuoter(async (ctx) => {
    const data = followUpSchema.parse(input);
    await addFollowUp(ctx, data);
    refresh(data.quoteId);
    return {};
  });
}

export async function saveInternalNote(input: z.input<typeof internalNoteSchema>): Promise<Result> {
  return runQuoter(async (ctx) => {
    const data = internalNoteSchema.parse(input);
    await addInternalNote(ctx, data);
    refresh(data.quoteId);
    return {};
  });
}

export async function assignTo(input: z.input<typeof assignSchema>): Promise<Result> {
  return runQuoter(async (ctx) => {
    const data = assignSchema.parse(input);
    await assignQuote(ctx, data);
    refresh(data.quoteId);
    return {};
  });
}

export async function askReview(input: z.input<typeof reviewRequestSchema>): Promise<Result> {
  return runQuoter(async (ctx) => {
    const data = reviewRequestSchema.parse(input);
    await requestReview(ctx, data);
    refresh(data.quoteId);
    return {};
  });
}

export async function answerReviewRequest(input: z.input<typeof reviewAnswerSchema>): Promise<Result> {
  return runQuoter(async (ctx) => {
    const data = reviewAnswerSchema.parse(input);
    const quoteId = await answerReview(ctx, data);
    refresh(quoteId);
    return {};
  });
}
