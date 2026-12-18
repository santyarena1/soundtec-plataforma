import { TERMS_PATH } from "@/lib/terms";

/** Tilde obligatorio de aceptación de los Términos y condiciones (envía `acceptTerms=on`). */
export function TermsCheckbox({ error }: { error?: string }) {
  return (
    <div>
      <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-secondary/40 p-3 text-sm leading-relaxed">
        <input type="checkbox" name="acceptTerms" required className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary))]" />
        <span>
          Leí y acepto los{" "}
          <a href={TERMS_PATH} target="_blank" rel="noreferrer" className="font-semibold text-primary underline underline-offset-2">
            Términos y condiciones
          </a>{" "}
          del PORTAL SOUNDTEC.
        </span>
      </label>
      {error ? <p className="mt-1 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
