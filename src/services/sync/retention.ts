/**
 * Límite del registro de sincronizaciones: el detalle por producto
 * (SyncStagedProduct) se guarda 60 días; después se borra (la corrida y sus
 * totales quedan). Además se vacían los datos crudos que guardaban las corridas
 * viejas, que no se usan y llevaron la tabla a cientos de MB. Va por tandas
 * para no frenar el cron.
 */

import { prisma } from "@/lib/prisma";

export const SYNC_DETAIL_RETENTION_DAYS = 60;
const DAY_MS = 86_400_000;
const BATCH = 5_000;

export interface PruneResult {
  deleted: number;
  compacted: number;
}

export async function pruneSyncDetail(now: Date = new Date()): Promise<PruneResult> {
  const cutoff = new Date(now.getTime() - SYNC_DETAIL_RETENTION_DAYS * DAY_MS);
  const deleted = await prisma.$executeRaw`
    DELETE FROM "SyncStagedProduct"
    WHERE id IN (
      SELECT sp.id FROM "SyncStagedProduct" sp
      JOIN "SyncRun" r ON r.id = sp."syncRunId"
      WHERE r."startedAt" < ${cutoff}
      LIMIT ${BATCH}
    )
  `;
  const compacted = await prisma.$executeRaw`
    UPDATE "SyncStagedProduct"
    SET "rawJson" = '{}'::jsonb,
        "normalizedJson" = jsonb_build_object('name', "normalizedJson"->'name', 'brandName', "normalizedJson"->'brandName')
    WHERE id IN (
      SELECT id FROM "SyncStagedProduct"
      WHERE "rawJson" <> '{}'::jsonb
      LIMIT ${BATCH}
    )
  `;
  return { deleted, compacted };
}
