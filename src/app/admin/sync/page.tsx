import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";
import { PageHeader } from "@/components/ui/page-header";
import { SyncBoard } from "./_board";

export const metadata = { title: "Admin · Sincronización" };

export default async function SyncPage() {
  await requireAdmin();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sincronización de productos"
        description="Precios, stock y fichas que llegan de cada proveedor. Cada corrida se puede abrir para ver producto por producto qué cambió, y revertir si hace falta."
      />
      <SyncBoard />
      <div className="flex flex-wrap justify-end gap-4">
        <Link href="/admin/sync/code-names" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
          Nombres por código
        </Link>
        <Link href="/admin/sync/legacy" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
          Herramientas clásicas
        </Link>
      </div>
    </div>
  );
}
