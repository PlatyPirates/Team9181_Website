import SiteHeaderShell from "./SiteHeaderShell";
import HeaderAccount from "./HeaderAccount";
import { heroSrc } from "@/lib/site-seasons";
import { liveSeasons } from "@/lib/site-seasons-server";

// Static: the account button is filled in by the browser (see HeaderAccount), and the published seasons are cached.
export default async function SiteHeader() {
  const seasons = (await liveSeasons()).map(({ year, page: p, media }) => ({ year, game: p.game ?? "", robot: p.robot ?? "", tag: p.tag ?? "", photo: heroSrc(p, media, true) }));
  return <SiteHeaderShell account={<HeaderAccount />} seasons={seasons} />;
}
