"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Loader2, MessageSquareText, StickyNote, UserRoundCheck, UserRoundSearch } from "lucide-react";
import { Modal } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { FOLLOW_UP_CHANNELS, type FollowUpChannel } from "@/lib/cotizador/core";
import { answerReviewRequest, askReview, assignTo, saveFollowUp, saveInternalNote } from "@/server/actions/cotizador-collab";
import { showToast } from "@/components/portal/portal-toaster";

type Result = { ok: true } | { ok: false; error: string };

const FIELD = "w-full rounded-md border border-input bg-card px-3 text-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40";
const PRIMARY_BTN = "inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60";
const OUTLINE_BTN = "flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-border bg-card text-[15px] font-semibold hover:bg-secondary disabled:opacity-50";

/** Hoy en Buenos Aires, para el input de fecha. */
const todayInput = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

function useSave() {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  async function save(fn: () => Promise<Result>, success: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      if (!res.ok) {
        setError(res.error);
        return false;
      }
      showToast({ type: "success", title: success });
      router.refresh();
      return true;
    } catch {
      setError("No se pudo guardar. Revisá la conexión.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, save };
}

function ErrorText({ error }: { error: string | null }) {
  return error ? <p className="rounded-md bg-destructive/10 px-3 py-2 text-[15px] text-destructive">{error}</p> : null;
}

// ─── Seguimiento ────────────────────────────────────────────────────────────

export interface FollowUpView {
  id: string;
  contactedAt: string;
  channel: FollowUpChannel;
  comment: string;
  nextContactAt: string | null;
  author: string;
}

export function FollowUpSection({ quoteId, items, canAdd, due }: { quoteId: string; items: FollowUpView[]; canAdd: boolean; due: { label: string; tone: "overdue" | "today" | "future" } | null }) {
  const { busy, error, save } = useSave();
  const [contactedAt, setContactedAt] = React.useState("");
  const [channel, setChannel] = React.useState<FollowUpChannel>("call");
  const [comment, setComment] = React.useState("");
  const [next, setNext] = React.useState("");

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-card" data-testid="follow-up">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <MessageSquareText className="h-5 w-5 text-primary" aria-hidden /> Seguimiento
        </h2>
        {due ? (
          <span className={cn("rounded-full px-3 py-1 text-sm font-semibold", due.tone === "future" ? "bg-secondary text-foreground" : "bg-warning/10 text-warning")}>
            <CalendarClock className="mr-1 inline h-4 w-4 align-[-3px]" aria-hidden /> {due.label}
          </span>
        ) : null}
      </div>
      <p className="text-[15px] text-muted-foreground">Cada vez que hablás con el cliente, anotalo acá. Si quedaste en volver a llamarlo, poné el próximo contacto y te lo recordamos en «Para mí».</p>

      {canAdd ? (
        <form
          className="space-y-3 rounded-xl bg-secondary/50 p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await save(() => saveFollowUp({ quoteId, contactedAt: contactedAt || null, channel, comment, nextContactAt: next || null }), "Contacto guardado");
            if (ok) {
              setComment("");
              setNext("");
              setContactedAt("");
            }
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-[15px] font-semibold">¿Cuándo hablaron?</span>
              <input type="date" value={contactedAt} max={todayInput()} onChange={(e) => setContactedAt(e.target.value)} className={`${FIELD} h-11`} aria-describedby="fu-now" />
              <span id="fu-now" className="block text-xs text-muted-foreground">Vacío = ahora.</span>
            </label>
            <label className="block space-y-1.5">
              <span className="text-[15px] font-semibold">¿Por dónde?</span>
              <select value={channel} onChange={(e) => setChannel(e.target.value as FollowUpChannel)} className={`${FIELD} h-11`}>
                {Object.entries(FOLLOW_UP_CHANNELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block space-y-1.5">
            <span className="text-[15px] font-semibold">¿Qué hablaron?</span>
            <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} placeholder="Ej. le interesa, espera la aprobación del directorio el viernes" className={`${FIELD} py-2`} />
          </label>
          <label className="block space-y-1.5 sm:max-w-xs">
            <span className="text-[15px] font-semibold">Próximo contacto (opcional)</span>
            <input type="date" value={next} min={todayInput()} onChange={(e) => setNext(e.target.value)} className={`${FIELD} h-11`} />
          </label>
          <ErrorText error={error} />
          <button type="submit" disabled={busy} className={PRIMARY_BTN}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Guardar contacto
          </button>
        </form>
      ) : null}

      {items.length ? (
        <ol className="space-y-3">
          {items.map((f) => (
            <li key={f.id} className="border-l-2 border-primary/30 pl-3">
              <p className="text-sm text-muted-foreground">
                <strong className="font-semibold text-foreground">{f.contactedAt}</strong> · {FOLLOW_UP_CHANNELS[f.channel] ?? f.channel} · cargó {f.author}
              </p>
              <p className="mt-0.5 whitespace-pre-line text-[15px] leading-snug">{f.comment}</p>
              {f.nextContactAt ? <p className="mt-0.5 text-sm font-medium text-primary">Próximo contacto: {f.nextContactAt}</p> : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-[15px] text-muted-foreground">Todavía no hay contactos anotados.</p>
      )}
    </section>
  );
}

// ─── Notas internas ─────────────────────────────────────────────────────────

export interface NoteView {
  id: string;
  body: string;
  author: string;
  at: string;
}

export function InternalNotesSection({ quoteId, notes, canAdd }: { quoteId: string; notes: NoteView[]; canAdd: boolean }) {
  const { busy, error, save } = useSave();
  const [body, setBody] = React.useState("");
  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-card" data-testid="internal-notes">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <StickyNote className="h-5 w-5 text-primary" aria-hidden /> Notas internas
      </h2>
      <p className="text-[15px] text-muted-foreground">Solo las ve el equipo de SOUNDTEC: el cliente no las ve nunca.</p>
      {canAdd ? (
        <form
          className="space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save(() => saveInternalNote({ quoteId, body }), "Nota guardada")) setBody("");
          }}
        >
          <textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} maxLength={3000} aria-label="Nota interna" placeholder="Ej. el cliente pidió mantener el precio hasta fin de mes" className={`${FIELD} py-2`} />
          <ErrorText error={error} />
          <button type="submit" disabled={busy} className={PRIMARY_BTN}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Agregar nota
          </button>
        </form>
      ) : null}
      {notes.length ? (
        <ul className="space-y-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-lg bg-secondary/60 px-3 py-2">
              <p className="whitespace-pre-line text-[15px] leading-snug">{n.body}</p>
              <p className="mt-1 text-[13px] text-muted-foreground">
                {n.author} · {n.at}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[15px] text-muted-foreground">Sin notas.</p>
      )}
    </section>
  );
}

// ─── Equipo: asignar y revisión ─────────────────────────────────────────────

export interface StaffView {
  id: string;
  name: string;
}

export interface ReviewView {
  id: string;
  reviewer: string;
  reviewerId: string;
  requestedBy: string;
  comment: string;
  status: "PENDING" | "REVIEWED" | "RETURNED";
  response: string | null;
  at: string;
}

export function TeamSection({
  quoteId,
  ownerName,
  creatorName,
  staff,
  ownerId,
  viewerId,
  canManage,
  canAnswer,
  answersAny = false,
  assignees,
  reviews,
}: {
  quoteId: string;
  ownerName: string;
  creatorName: string | null;
  staff: StaffView[];
  /** A quién se la puede pasar (por defecto, a cualquiera de `staff`). */
  assignees?: StaffView[];
  /** Responde cualquier revisión pendiente, no solo las suyas (admin o quien supervisa a quien la tiene). */
  answersAny?: boolean;
  ownerId: string;
  viewerId: string;
  canManage: boolean;
  /** Puede responder revisiones (no en «Ver como»). */
  canAnswer: boolean;
  reviews: ReviewView[];
}) {
  const [dialog, setDialog] = React.useState<null | "assign" | "review">(null);
  return (
    <section className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-card" data-testid="quote-team">
      <h2 className="text-lg font-semibold">Equipo</h2>
      <p className="text-[15px]">
        La tiene <strong className="font-semibold">{ownerName}</strong>
        {creatorName ? <span className="text-muted-foreground"> · la armó {creatorName}</span> : null}
      </p>
      {canManage ? (
        <div className="space-y-2">
          <button type="button" onClick={() => setDialog("assign")} className={OUTLINE_BTN}>
            <UserRoundCheck className="h-5 w-5 text-primary" aria-hidden /> Asignar a…
          </button>
          <button type="button" onClick={() => setDialog("review")} className={OUTLINE_BTN}>
            <UserRoundSearch className="h-5 w-5 text-primary" aria-hidden /> Pedir revisión
          </button>
        </div>
      ) : null}

      {reviews.length ? (
        <div className="space-y-2 border-t border-border pt-3">
          <h3 className="text-[15px] font-semibold">Revisiones</h3>
          {reviews.map((r) => (
            <ReviewItem key={r.id} review={r} mine={canAnswer && (r.reviewerId === viewerId || answersAny)} />
          ))}
        </div>
      ) : null}

      <PickUserDialog
        open={dialog === "assign"}
        title="Asignar a otro usuario"
        description="La nueva persona pasa a tenerla en sus «Mis cotizaciones» y le llega un aviso. Vos la seguís pudiendo ver."
        users={(assignees ?? staff).filter((s) => s.id !== ownerId)}
        commentLabel="Comentario (opcional)"
        commentRequired={false}
        confirm="Asignar"
        onClose={() => setDialog(null)}
        onConfirm={(userId, comment) => assignTo({ quoteId, userId, comment: comment || null })}
        success="Cotización asignada"
      />
      <PickUserDialog
        open={dialog === "review"}
        title="Pedir revisión"
        description="Le llega un aviso (mail y «Para mí») y responde con «Revisada» o la devuelve con observaciones."
        users={staff.filter((s) => s.id !== viewerId)}
        commentLabel="¿Qué querés que revise?"
        commentRequired
        confirm="Pedir revisión"
        onClose={() => setDialog(null)}
        onConfirm={(reviewerId, comment) => askReview({ quoteId, reviewerId, comment })}
        success="Revisión pedida"
      />
    </section>
  );
}

function ReviewItem({ review, mine }: { review: ReviewView; mine: boolean }) {
  const { busy, error, save } = useSave();
  const [response, setResponse] = React.useState("");
  const status =
    review.status === "PENDING" ? `Esperando a ${review.reviewer}` : review.status === "REVIEWED" ? `Revisada por ${review.reviewer}` : `Devuelta por ${review.reviewer} con observaciones`;
  return (
    <div className="rounded-lg border border-border px-3 py-2.5" data-testid="review-item">
      <p className="text-[15px]">
        <span className="text-muted-foreground">{review.requestedBy} pidió:</span> «{review.comment}»
      </p>
      <p className={cn("mt-0.5 text-sm font-semibold", review.status === "PENDING" ? "text-warning" : review.status === "REVIEWED" ? "text-primary" : "text-destructive")}>{status}</p>
      {review.response ? <p className="mt-0.5 text-[15px]">«{review.response}»</p> : null}
      <p className="text-[13px] text-muted-foreground">{review.at}</p>
      {mine && review.status === "PENDING" ? (
        <div className="mt-2 space-y-2">
          <textarea rows={2} value={response} onChange={(e) => setResponse(e.target.value)} aria-label="Tu respuesta" placeholder="Comentario (obligatorio si la devolvés)" className={`${FIELD} py-2`} />
          <ErrorText error={error} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy} onClick={() => void save(() => answerReviewRequest({ reviewId: review.id, decision: "REVIEWED", response: response || null }), "Marcada como revisada")} className="h-11 rounded-lg bg-accent px-3 text-[15px] font-semibold text-accent-foreground hover:bg-accent/90 disabled:opacity-60">
              Revisada
            </button>
            <button type="button" disabled={busy} onClick={() => void save(() => answerReviewRequest({ reviewId: review.id, decision: "RETURNED", response: response || null }), "Devuelta con observaciones")} className="h-11 rounded-lg border-2 border-destructive/40 px-3 text-[15px] font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-60">
              Devolver con observaciones
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PickUserDialog(props: {
  open: boolean;
  title: string;
  description: string;
  users: StaffView[];
  commentLabel: string;
  commentRequired: boolean;
  confirm: string;
  success: string;
  onClose: () => void;
  onConfirm: (userId: string, comment: string) => Promise<Result>;
}) {
  const { busy, error, save } = useSave();
  const [userId, setUserId] = React.useState("");
  const [comment, setComment] = React.useState("");
  React.useEffect(() => {
    if (props.open) {
      setUserId("");
      setComment("");
    }
  }, [props.open]);
  if (!props.open) return null;
  return (
    <Modal
      open
      onClose={props.onClose}
      title={props.title}
      description={<span className="text-[15px]">{props.description}</span>}
      footer={
        <>
          <button type="button" onClick={props.onClose} className="h-11 rounded-lg px-4 text-[15px] font-medium text-muted-foreground hover:bg-secondary">
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy || !userId || (props.commentRequired && comment.trim().length < 3)}
            onClick={async () => {
              if (await save(() => props.onConfirm(userId, comment.trim()), props.success)) props.onClose();
            }}
            className={PRIMARY_BTN}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} {props.confirm}
          </button>
        </>
      }
    >
      <label className="mb-4 block space-y-1.5">
        <span className="text-[15px] font-semibold">Usuario</span>
        <select value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Usuario" className={`${FIELD} h-11`}>
          <option value="">Elegí a quién…</option>
          {props.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block space-y-1.5">
        <span className="text-[15px] font-semibold">{props.commentLabel}</span>
        <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1500} className={`${FIELD} py-2`} />
      </label>
      <div className="mt-2">
        <ErrorText error={error} />
      </div>
    </Modal>
  );
}
