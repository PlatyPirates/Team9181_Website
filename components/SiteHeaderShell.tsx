"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { asset } from "@/lib/asset";
import { Wrap } from "@/components/ui";
import SiteThemeToggle from "@/components/SiteThemeToggle";
import { NAV_LINKS, type NavLink } from "@/lib/site-nav";
import { SiteSeasonControls, useSiteSeason } from "@/components/SiteFestive";
import SantaHat from "@/components/SantaHat";
import FestiveGarland from "@/components/FestiveGarland";

const isCurrent = (pathname: string, href: string) =>
  (pathname.replace(/\/$/, "") || "/") === (href.replace(/\/$/, "") || "/");

// A dropdown parent counts as current when you're on any of its pages.
const isSectionCurrent = (pathname: string, link: NavLink) =>
  isCurrent(pathname, link.href) || !!link.children?.some((c) => isCurrent(pathname, c.href));

const linkClass =
  "rounded px-3 py-2 text-[0.92rem] font-semibold text-parchment no-underline hover:bg-gold/18 hover:text-gold-light aria-[current=page]:bg-gold/18 aria-[current=page]:text-gold-light aria-[current=page]:shadow-[inset_0_-3px_0_var(--color-gold)] max-[960px]:px-2 max-[960px]:landscape:py-1.5 max-[960px]:text-[0.85rem] max-[659px]:px-1.5";

export default function SiteHeaderShell({ account }: { account: ReactNode }) {
  const [open, setOpen] = useState(false);
  // Which dropdown the mouse is over. Tracked in JS rather than CSS :hover, because
  // Tailwind's hover: only applies on devices that report a hover-capable pointer, which
  // some touchscreen laptops don't, even with a mouse plugged in.
  const [hovered, setHovered] = useState<string | null>(null);
  const pathname = usePathname();
  const { on: festive } = useSiteSeason();

  // Phones: put the menu away once the visitor scrolls the page.
  useEffect(() => {
    if (!open || !window.matchMedia("(max-width: 960px)").matches) return;
    const from = window.scrollY;
    const onScroll = () => {
      if (Math.abs(window.scrollY - from) > 60) setOpen(false);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [open]);

  return (
    <header className="theme-fixed sticky top-0 z-50 border-b-4 border-gold bg-maroon-deep">
      {/* Three columns: the centered content lines up with the page, and the
          light/dark switch sits in the window's far-right corner (on phones it
          moves into the menu instead). */}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1120px)_1fr] items-center">
      <div aria-hidden />
      <Wrap className="flex w-full flex-wrap items-center justify-between gap-4 py-3 max-[960px]:gap-x-3 max-[960px]:gap-y-1 max-[960px]:py-1.5">
        <Link href="/" className="flex items-center gap-3 max-[345px]:gap-1.5 text-cream no-underline hover:text-cream">
          <span className="relative block shrink-0">
            <img src={asset("/platypus_9181.svg")} alt="" className="block size-[35px]" />
            {festive && <SantaHat />}
          </span>
          {/* Small phones held sideways need this room for the settings while the menu is open. */}
          <span className={`flex flex-col leading-[1.1] ${open ? "min-[560px]:max-[659px]:hidden" : ""}`}>
            <strong className="font-display text-[1.25rem] font-extrabold text-cream">PlatyPirates</strong>
            <span className="font-mono text-[0.72rem] tracking-[0.12em] text-gold-light max-[345px]:tracking-normal">FRC TEAM No. 9181</span>
          </span>
        </Link>

        <button
          className="hidden rounded border-2 border-gold bg-transparent px-2.5 py-1.5 text-base text-cream max-[960px]:inline-block max-[960px]:order-2"
          aria-expanded={open}
          aria-controls="primary-nav"
          onClick={() => setOpen((o) => !o)}
        >
          ☰ Menu
        </button>

        {/* Phones: the open nav box dissolves (contents) so its two parts join the header's
            own rows. The links take slim rows under the logo; the settings sit beside the
            Menu button, or below the links when held upright. */}
        <nav
          id="primary-nav"
          aria-label="Primary"
          className={`flex flex-1 flex-wrap items-center justify-end gap-1 ${open ? "max-[960px]:contents" : "max-[960px]:hidden"}`}
        >
          <div className="flex flex-wrap gap-1 max-[960px]:order-3 max-[960px]:basis-full">
            {NAV_LINKS.map((link) => {
              const current = isSectionCurrent(pathname, link);
              if (!link.children) {
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={current ? "page" : undefined}
                    onClick={() => setOpen(false)}
                    className={linkClass}
                  >
                    {link.label}
                  </Link>
                );
              }
              return (
                <div
                  key={link.href}
                  data-open={hovered === link.href}
                  onMouseEnter={() => setHovered(link.href)}
                  onMouseLeave={() => setHovered(null)}
                  className="group relative max-[960px]:flex"
                >
                  <Link
                    href={link.href}
                    aria-current={current ? "page" : undefined}
                    aria-haspopup="true"
                    onClick={(e) => {
                      // Close the dropdown on click, same as its child links do.
                      setOpen(false);
                      setHovered(null);
                      e.currentTarget.blur(); // otherwise focus keeps the menu open after navigating
                    }}
                    className={`${linkClass} inline-flex items-center gap-1.5`}
                  >
                    {link.label}
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 10 6"
                      className="size-2.5 transition-transform duration-350 group-data-[open=true]:rotate-180 group-focus-within:rotate-180 max-[960px]:hidden"
                    >
                      <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                    </svg>
                  </Link>
                  {/* pt-2 bridges the gap so the menu stays open while the pointer moves down to it */}
                  <div className="invisible absolute top-full left-0 z-50 pt-2 opacity-0 -translate-y-2 transition-[opacity,translate,visibility] duration-350 ease-out group-data-[open=true]:visible group-focus-within:visible group-data-[open=true]:opacity-100 group-focus-within:opacity-100 group-data-[open=true]:translate-y-0 group-focus-within:translate-y-0 max-[960px]:visible max-[960px]:static max-[960px]:translate-y-0 max-[960px]:pt-0 max-[960px]:opacity-100 motion-reduce:transition-none">
                    <ul className="origin-top scale-y-[0.6] transition-[scale] duration-380 ease-[cubic-bezier(0.34,1.5,0.5,1)] group-data-[open=true]:scale-y-100 group-focus-within:scale-y-100 max-[960px]:scale-y-100 motion-reduce:transition-none min-w-[200px] overflow-hidden rounded-md border border-gold/40 border-t-[3px] border-t-gold bg-maroon-deep py-1.5 shadow-[0_10px_24px_rgba(0,0,0,0.3)] max-[960px]:min-w-0 max-[960px]:border-0 max-[960px]:bg-transparent max-[960px]:py-0 max-[960px]:shadow-none">
                      {link.children.map((child, i) => (
                        <li
                          key={child.href}
                          // Links slide in one after another as the menu unfolds.
                          style={{ transitionDelay: hovered === link.href ? `${100 + i * 70}ms` : "0ms" }}
                          className={`${child.href === link.href ? "max-[960px]:hidden " : ""}-translate-x-3 opacity-0 transition-[opacity,translate] duration-260 ease-out group-data-[open=true]:translate-x-0 group-focus-within:translate-x-0 group-data-[open=true]:opacity-100 group-focus-within:opacity-100 max-[960px]:translate-x-0 max-[960px]:opacity-100 motion-reduce:transition-none`}
                        >
                          <Link
                            href={child.href}
                            aria-current={isCurrent(pathname, child.href) ? "page" : undefined}
                            onClick={(e) => {
                              setOpen(false);
                              setHovered(null);
                              e.currentTarget.blur(); // otherwise focus keeps the menu open after navigating
                            }}
                            className="block px-4 py-2 text-[0.9rem] font-semibold whitespace-nowrap text-parchment no-underline hover:bg-gold/18 hover:text-gold-light aria-[current=page]:text-gold-light max-[960px]:rounded max-[960px]:px-2 max-[960px]:font-normal max-[960px]:landscape:py-1.5 max-[960px]:text-[0.85rem] max-[659px]:px-1.5"
                          >
                            {child.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="ml-auto flex items-center gap-2 max-[960px]:order-1 max-[960px]:shrink-0 max-[559px]:order-4 max-[559px]:ml-0 max-[559px]:basis-full">
            <span className="hidden items-center gap-2 max-[960px]:inline-flex">
              <SiteSeasonControls />
              <SiteThemeToggle />
            </span>
            {account}
          </div>
        </nav>
      </Wrap>
      <div className="flex items-center justify-end gap-2 pr-4 sm:pr-6 max-[960px]:hidden">
        <SiteSeasonControls />
        <SiteThemeToggle />
      </div>
      </div>
      {festive && <FestiveGarland />}
    </header>
  );
}
