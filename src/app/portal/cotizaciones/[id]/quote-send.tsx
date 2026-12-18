"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Copy, Download, ExternalLink, Loader2, Mail, MessageCircle } from "lucide-react";
import { quoteLinkCopied, sendQuoteByMail, sendQuoteByWhatsapp } from "@/server/actions/cotizador";
import { showToast } from "@/components/portal/portal-toaster";

/** «¿Cómo se la mandás?»: mail, WhatsApp, PDF o link. Cualquiera la deja «Enviada». */
export function QuoteSendBox({
  quoteId,
  hasLines,
  clientEmail,
  clientWhatsapp,
  publicUrl,
  pendingDiscount,
}: {
  quoteId: string;
  hasLines: boolean;
  clientEmail: string;
  clientWhatsapp: string;
  publicUrl: string;
  pendingDiscount: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = React.useState(clientEmail);
  const [message, setMessage] = React.useState("");
  const [mailOpen, setMailOpen] = React.useState(false);
  const [busy, setBusy] = React.useState<null | "mail" | "wa" | "link">(null);

  const big = "flex h-12 w-full items-center justify-center gap-2 rounded-lg text-[16px] font-semibold transition-colors disabled:opacity-50";

  async function sendMail() {
    setBusy("mail");
    try {
      const res = await sendQuoteByMail({ quoteId, to: email, message });
      if (!res.ok) {
        showToast({ type: "error", title: res.error });
        return;
      }
      showToast({ type: "success", title: res.queued ? "Quedó en cola: sale en unos minutos" : `Mandada a ${email}` });
      setMailOpen(false);
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function sendWhatsapp() {
    // La ventana se abre en el clic (si no, el navegador la bloquea) y se completa con el link.
    const win = window.open("about:blank", "_blank");
    setBusy("wa");
    try {
      const res = await sendQuoteByWhatsapp(quoteId);
      if (!res.ok) {
        win?.close();
        showToast({ type: "error", title: res.error });
        return;
      }
      if (win) win.location.href = res.url;
      else window.location.href = res.url;
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function copyLink() {
    setBusy("link");
    try {
      const res = await quoteLinkCopied(quoteId);
      if (!res.ok) {
        showToast({ type: "error", title: res.error });
        return;
      }
      await navigator.clipboard.writeText(res.url).catch(() => undefined);
      showToast({ type: "success", title: "Link copiado", description: "Pegalo donde quieras. Cuando el cliente lo abra, la vas a ver como «Vista»." });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border-2 border-success/40 bg-card p-5 shadow-card" data-testid="send-box">
      <h2 className="text-lg font-semibold">Enviar cotización</h2>
      {pendingDiscount ? <p className="rounded-md bg-warning/10 px-3 py-2 text-[15px] text-warning">Hay un descuento esperando aprobación. Podés mandarla así o esperar a que lo aprueben.</p> : null}
      {!hasLines ? <p className="text-[15px] text-muted-foreground">Agregá productos para poder mandarla.</p> : null}

      {mailOpen ? (
        <div className="space-y-3 rounded-lg border border-border bg-secondary/30 p-3">
          <label className="block space-y-1">
            <span className="text-[15px] font-semibold">Mail del cliente</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 w-full rounded-md border border-input bg-card px-3 text-base shadow-sm" placeholder="nombre@empresa.com" />
          </label>
          <label className="block space-y-1">
            <span className="text-[15px] font-semibold">Mensaje (opcional)</span>
            <textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1500} className="w-full rounded-md border border-input bg-card px-3 py-2 text-[15px] shadow-sm" placeholder="Si lo dejás vacío va un saludo corto con el detalle." />
          </label>
          <div className="flex gap-2">
            <button type="button" disabled={busy !== null || !email} onClick={() => void sendMail()} className={`${big} bg-success text-success-foreground hover:bg-success/90`}>
              {busy === "mail" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" aria-hidden />}
              Mandar
            </button>
            <button type="button" onClick={() => setMailOpen(false)} className="h-12 shrink-0 rounded-lg px-4 text-[15px] font-medium text-muted-foreground hover:bg-secondary">
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button type="button" disabled={!hasLines || busy !== null} onClick={() => setMailOpen(true)} className={`${big} bg-success text-success-foreground hover:bg-success/90`}>
          <Mail className="h-5 w-5" aria-hidden /> Enviar por mail
        </button>
      )}

      <button type="button" disabled={!hasLines || busy !== null} onClick={() => void sendWhatsapp()} className={`${big} border-2 border-success bg-card text-success hover:bg-success/10`}>
        {busy === "wa" ? <Loader2 className="h-4 w-4 animate-spin" /> : <MessageCircle className="h-5 w-5" aria-hidden />}
        Enviar por WhatsApp
      </button>
      {!clientWhatsapp && hasLines ? <p className="-mt-1 text-sm text-muted-foreground">El cliente no tiene WhatsApp cargado: vas a elegir el contacto en WhatsApp.</p> : null}

      <div className="grid grid-cols-2 gap-2">
        <a
          href={hasLines ? `/api/cotizador/${quoteId}/pdf` : undefined}
          aria-disabled={!hasLines}
          onClick={() => window.setTimeout(() => router.refresh(), 2500)}
          className={`${big} border border-border bg-card text-[15px] hover:bg-secondary ${!hasLines ? "pointer-events-none opacity-50" : ""}`}
        >
          <Download className="h-4 w-4" aria-hidden /> Descargar PDF
        </a>
        <button type="button" disabled={!hasLines || busy !== null} onClick={() => void copyLink()} className={`${big} border border-border bg-card text-[15px] hover:bg-secondary`}>
          {busy === "link" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Copy className="h-4 w-4" aria-hidden />}
          Copiar link
        </button>
      </div>
      {hasLines ? (
        <a href={publicUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-[15px] font-medium text-primary hover:underline">
          <ExternalLink className="h-4 w-4" aria-hidden /> Ver cómo la ve el cliente
        </a>
      ) : null}
      <p className="text-sm text-muted-foreground">Precios en USD + IVA. Al mandarla los precios quedan congelados.</p>
    </section>
  );
}
