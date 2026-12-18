import { Eye } from "lucide-react";

/** «Ver como»: las cotizaciones del usuario visto, sin poder cambiar nada. */
export function ReadOnlyBanner({ name }: { name: string }) {
  return (
    <p className="flex items-center gap-2 rounded-xl border-2 border-primary/30 bg-primary/5 px-4 py-3 text-[16px] font-semibold text-primary" data-testid="quoter-read-only">
      <Eye className="h-5 w-5 shrink-0" aria-hidden /> Estás viendo las cotizaciones de {name}, solo lectura.
    </p>
  );
}
