"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SyncSourceSchedule } from "@/services/sync/schedule";

const FREQUENCIES = [
  { value: 1, label: "Cada hora" },
  { value: 6, label: "Cada 6 horas" },
  { value: 24, label: "Todos los días" },
  { value: 168, label: "Una vez por semana" },
] as const;

interface Props {
  value: SyncSourceSchedule;
  saving: boolean;
  onSave: (next: SyncSourceSchedule) => void;
  onCancel: () => void;
}

/** Programación automática de una fuente (el cron pasa cada hora y corre lo que toca). */
export function ScheduleEditor({ value, saving, onSave, onCancel }: Props) {
  const [draft, setDraft] = useState<SyncSourceSchedule>(value);
  const isPreset = FREQUENCIES.some((frequency) => frequency.value === draft.everyHours);
  return (
    <div className="space-y-3 rounded-md border border-border bg-secondary/40 p-3" data-testid="schedule-editor">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={draft.enabled} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })} />
        Correr sola
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">Frecuencia</span>
          <select
            value={draft.everyHours}
            disabled={!draft.enabled}
            onChange={(event) => setDraft({ ...draft, everyHours: Number(event.target.value) })}
            className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
          >
            {!isPreset ? <option value={draft.everyHours}>Cada {draft.everyHours} horas</option> : null}
            {FREQUENCIES.map((frequency) => (
              <option key={frequency.value} value={frequency.value}>
                {frequency.label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="block text-xs font-medium text-muted-foreground">Hora (Argentina)</span>
          <select
            value={draft.atHourArg ?? ""}
            disabled={!draft.enabled}
            onChange={(event) => setDraft({ ...draft, atHourArg: event.target.value === "" ? null : Number(event.target.value) })}
            className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
          >
            <option value="">Cualquiera</option>
            {Array.from({ length: 24 }, (_, hour) => (
              <option key={hour} value={hour}>
                {String(hour).padStart(2, "0")}:00
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
          Cancelar
        </Button>
        <Button size="sm" onClick={() => onSave(draft)} disabled={saving}>
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          Guardar
        </Button>
      </div>
    </div>
  );
}
