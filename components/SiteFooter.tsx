import Link from "next/link";
import { Wrap, externalLink } from "@/components/ui";
import { liveSeasons } from "@/lib/site-seasons-server";
import { ReportLink } from "@/components/report/ReportButton";
import { publicReports } from "@/lib/reports-server";
import { SOCIALS } from "@/lib/socials";

const SITE_LINKS = [
  { href: "/team", label: "Meet the Crew" },
  { href: "/robots", label: "Robots & Season Log" },
  { href: "/sponsors", label: "Sponsors" },
  { href: "/sponsors/levels", label: "Become a Sponsor" },
  { href: "/resources", label: "Resources" },
];

const heading = "mb-2.5 text-[0.95rem] text-gold-light";
const link = "text-gold-light hover:text-gold-light";

export default async function SiteFooter() {
  const seasons = (await liveSeasons()).length > 0;
  return (
    <footer className="theme-fixed mt-10 bg-maroon-deep pt-10 pb-7 text-parchment">
      <Wrap>
        <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-7 max-[700px]:grid-cols-1">
          <div>
            <h4 className={heading}>PlatyPirates — FRC 9181</h4>
            <p>An all-girls FIRST Robotics Community team.</p>
          </div>
          <div>
            <h4 className={heading}>Site</h4>
            <ul>
              {SITE_LINKS.map((l) => (seasons && l.href === "/robots" ? { href: "/seasons", label: "Seasons" } : l)).map(({ href, label }) => (
                <li key={href} className="mb-1.5 text-[0.92rem]">
                  <Link href={href} className={link}>{label}</Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className={heading}>Connect</h4>
            <ul>
              {SOCIALS.map((so) => (
                <li key={so.key} className="mb-1.5 text-[0.92rem]">
                  <a href={so.href} className={link} {...externalLink}>
                    {so.name} {so.handle}
                  </a>
                </li>
              ))}
              <li className="mb-1.5 text-[0.92rem]">
                <Link href="/join" className={link}>Contact / Join</Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-7 flex flex-wrap justify-between gap-2 border-t border-parchment/20 pt-[18px] font-mono text-[0.75rem] text-fog">
          <span>&copy; 2026 PlatyPirates, FRC Team 9181.</span>
          <span>
            <Link href="/privacy" className={link}>Privacy</Link> · <ReportLink visitors={await publicReports()} className={link} /> Built with Next.js &amp; Vercel.
          </span>
        </div>
      </Wrap>
    </footer>
  );
}
