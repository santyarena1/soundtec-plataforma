"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bookmark, Heart, LayoutDashboard, Package, Send } from "lucide-react";

const items = [
  { href: "/portal", label: "Inicio", icon: LayoutDashboard, exact: true },
  { href: "/portal/products", label: "Catálogo", icon: Package },
  { href: "/portal/wishlist", label: "Favoritos", icon: Heart },
  // Se ven pero todavía no se usan: «Próximamente», sin link.
  { href: "/portal/lists", label: "Listas", icon: Bookmark, comingSoon: true },
  { href: "/portal/requests", label: "Pedidos", icon: Send, comingSoon: true },
];

/** `showFavorites` en false: la empresa no tiene «Favoritos y listas» (ver lib/portal-access). */
export function PortalBottomNav({ showFavorites = true }: { showFavorites?: boolean }) {
  const pathname = usePathname();
  const visible = showFavorites ? items : items.filter((item) => item.href !== "/portal/wishlist");

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur md:hidden"
      style={{ paddingBottom: "max(0.35rem, env(safe-area-inset-bottom))" }}
      aria-label="Navegación del portal"
      data-tour="portal-nav"
    >
      <ul className={visible.length === 5 ? "grid grid-cols-5" : "grid grid-cols-4"}>
        {visible.map((item) => {
          if ("comingSoon" in item && item.comingSoon) {
            return (
              <li key={item.href}>
                <span
                  aria-disabled="true"
                  title="Próximamente"
                  className="flex cursor-not-allowed flex-col items-center gap-0.5 px-1 py-2 text-[10px] font-medium text-muted-foreground/50"
                >
                  <item.icon className="h-5 w-5" />
                  {item.label}
                  <span className="-mt-0.5 text-[9px] font-normal leading-none">Próximamente</span>
                </span>
              </li>
            );
          }
          const active = "exact" in item && item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                className={`flex flex-col items-center gap-0.5 px-1 py-2 text-[10px] font-medium ${
                  active ? "text-primary" : "text-muted-foreground"
                }`}
              >
                <item.icon className="h-5 w-5" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
