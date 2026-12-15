/**
 * Período de la pantalla Reportes: últimos 7 días (por defecto), últimos 30 o
 * de una fecha a otra (días enteros en hora de Buenos Aires). Puro.
 */
import { DAY_MS, startOfDayArt } from "@/lib/dashboard/periods";

export type ReportPeriodKind = "7" | "30" | "custom";

export type ReportPeriod = {
  kind: ReportPeriodKind;
  from: Date;
  to: Date;
  /** «últimos 7 días», «del 1 al 15 de dic.» */
  label: string;
  /** Para el formulario (YYYY-MM-DD en Buenos Aires). */
  fromInput: string;
  toInput: string;
};

/** Tope del rango personalizado: más que esto no aporta y pesa en la base. */
export const MAX_CUSTOM_DAYS = 366;

const ART_OFFSET_MS = 3 * 3_600_000;
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** «2026-12-15» del día en Buenos Aires. */
export function artDateInput(date: Date): string {
  return new Date(date.getTime() - ART_OFFSET_MS).toISOString().slice(0, 10);
}

/** Medianoche de Buenos Aires de un «YYYY-MM-DD», o null si no es una fecha válida. */
function parseArtDate(value: string | undefined): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((value ?? "").trim());
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = new Date(Date.UTC(y, m, d) + ART_OFFSET_MS);
  const back = new Date(date.getTime() - ART_OFFSET_MS);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m || back.getUTCDate() !== d) return null;
  return date;
}

function dayLabel(date: Date): string {
  const d = new Date(date.getTime() - ART_OFFSET_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}.`;
}

/** «del 1 dic. al 15 dic.» con el último día incluido. */
export function rangeLabel(from: Date, to: Date): string {
  const last = new Date(to.getTime() - 1);
  return artDateInput(from) === artDateInput(last) ? `del ${dayLabel(from)}` : `del ${dayLabel(from)} al ${dayLabel(last)}`;
}

function rolling(kind: "7" | "30", now: Date): ReportPeriod {
  const days = Number(kind);
  const from = new Date(now.getTime() - days * DAY_MS);
  return { kind, from, to: now, label: `últimos ${days} días`, fromInput: artDateInput(from), toInput: artDateInput(now) };
}

/**
 * Lee ?periodo=7|30|custom&desde=YYYY-MM-DD&hasta=YYYY-MM-DD. Lo que no se
 * entiende cae en 7 días; «hasta» en el futuro se corta en ahora; si vienen
 * invertidas se dan vuelta.
 */
export function parseReportPeriod(params: { periodo?: string; desde?: string; hasta?: string }, now: Date = new Date()): ReportPeriod {
  if (params.periodo === "30") return rolling("30", now);
  if (params.periodo !== "custom") return rolling("7", now);
  let start = parseArtDate(params.desde);
  let end = parseArtDate(params.hasta);
  if (!start && !end) return rolling("7", now);
  start ??= end!;
  end ??= startOfDayArt(now);
  if (start.getTime() > end.getTime()) [start, end] = [end, start];
  let to = new Date(end.getTime() + DAY_MS);
  if (to.getTime() > now.getTime()) to = now;
  let from = start;
  if (to.getTime() - from.getTime() > MAX_CUSTOM_DAYS * DAY_MS) from = new Date(to.getTime() - MAX_CUSTOM_DAYS * DAY_MS);
  if (from.getTime() >= to.getTime()) from = startOfDayArt(now);
  return { kind: "custom", from, to, label: rangeLabel(from, to), fromInput: artDateInput(from), toInput: artDateInput(new Date(to.getTime() - 1)) };
}

/** Días enteros (redondeado) que abarca el período. */
export function periodDays(period: { from: Date; to: Date }): number {
  return Math.max(1, Math.round((period.to.getTime() - period.from.getTime()) / DAY_MS));
}
