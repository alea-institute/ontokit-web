"use client";

import { useId } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { UserMenu } from "@/components/auth/user-menu";
import { NotificationBell } from "@/components/layout/notification-bell";
import { ThemeToggle } from "@/components/editor/ThemeToggle";
import { cn } from "@/lib/utils";
import { shouldShowAuthUI } from "@/lib/auth-mode";
import { usePRPartyCapabilities } from "@/lib/hooks/usePRPartyCapabilities";
import { useDismissableMenu } from "@/lib/hooks/useDismissableMenu";

const navLinks: { href: string; label: string; reviewerOnly?: boolean }[] = [
  { href: "/", label: "Projects" },
  // The first role-gated nav entry. Hidden while the capability query is in
  // flight as well as for non-reviewers: `isReviewer` fails closed, so a link
  // into a 403 can never flash on screen ahead of the permission behind it.
  { href: "/pr-party", label: "Review", reviewerOnly: true },
  { href: "/info", label: "Info" },
  { href: "/docs", label: "Documentation" },
  { href: "/api-docs", label: "API Reference" },
];

export function Header() {
  const pathname = usePathname();
  // Whether to show sign-in affordances (client-safe, reads build-time
  // NEXT_PUBLIC_* flags). Shared predicate with UserMenu to avoid drift.
  const showAuthUI = shouldShowAuthUI();
  const { isReviewer } = usePRPartyCapabilities();
  const visibleLinks = navLinks.filter((link) => !link.reviewerOnly || isReviewer);
  // Below `md` the link row does not fit, so the same links open from a button.
  const { isOpen, setIsOpen, containerRef, triggerRef } = useDismissableMenu();
  const menuId = useId();

  const renderLink = ({ href, label }: (typeof navLinks)[number], className: string, onClick?: () => void) => {
    const isActive = href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);
    return (
      <Link
        key={href}
        href={href}
        onClick={onClick}
        aria-current={isActive ? "true" : undefined}
        className={cn(
          "text-sm font-medium transition-colors px-3 rounded-md",
          className,
          isActive
            ? "bg-blue-100! text-blue-900! dark:bg-blue-900/50! dark:text-blue-100!"
            : "text-slate-600 hover:text-slate-900 hover:bg-slate-50 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/50"
        )}
      >
        {label}
      </Link>
    );
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm supports-backdrop-filter:bg-white/60">
      <div className="container mx-auto flex h-16 items-center justify-between px-4">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2">
            <span className="text-xl font-bold text-slate-900 dark:text-white">
              OntoKit
            </span>
          </Link>
          <nav aria-label="Main" className="hidden md:flex items-center gap-6">
            {visibleLinks.map((link) => renderLink(link, "py-1.5"))}
          </nav>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          {/* The narrowest phones have no room for it here; it moves into the menu. */}
          <div className="max-[379px]:hidden"><ThemeToggle /></div>
          {showAuthUI && <NotificationBell />}
          {showAuthUI && <UserMenu />}
          <div ref={containerRef} className="md:hidden">
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setIsOpen(!isOpen)}
              aria-label="Menu"
              aria-expanded={isOpen}
              aria-controls={isOpen ? menuId : undefined}
              className="flex h-9 w-9 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {isOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            </button>
            {isOpen && (
              <nav
                id={menuId}
                aria-label="Main"
                className="absolute inset-x-0 top-full flex flex-col gap-1 border-b border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900"
              >
                {visibleLinks.map((link) => renderLink(link, "py-3", () => setIsOpen(false)))}
                <div className="flex px-3 py-2 min-[380px]:hidden"><ThemeToggle /></div>
              </nav>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
