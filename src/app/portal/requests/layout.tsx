import { redirect } from "next/navigation";
import { CUSTOMER_ORDERS_ENABLED } from "@/lib/customer-orders";
import { viewerCanUse } from "@/server/portal-access-viewer";

/**
 * Pedidos del portal apagados (src/lib/customer-orders.ts) o la empresa sin
 * «Hacer pedidos» (lib/portal-access): cualquier ruta de pedidos vuelve al inicio.
 */
export default async function PortalRequestsLayout({ children }: { children: React.ReactNode }) {
  if (!CUSTOMER_ORDERS_ENABLED || !(await viewerCanUse("orders"))) redirect("/portal");
  return <>{children}</>;
}
