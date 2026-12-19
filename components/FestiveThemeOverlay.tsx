import type { PortalTheme } from "@/lib/portal-theme";
import TwinklingStars from "./TwinklingStars";
import FlyingSleigh from "./FlyingSleigh";
import SnowOverlay from "./SnowOverlay";
import WinterForestFooter from "./WinterForestFooter";

/**
 * Christmas decorations for every portal page, mounted once in the portal
 * layout so they keep running (no reset) while moving between apps. Stars and
 * the sleigh sit behind the page content; snow and the forest sit in front but
 * never catch clicks. The garland and Santa hat live in PortalHeader.
 */
export default function FestiveThemeOverlay({ theme }: { theme: PortalTheme }) {
  return (
    <>
      <TwinklingStars />
      <FlyingSleigh />
      {/* White flakes vanish on the light theme, so use a soft slate there. */}
      <SnowOverlay color={theme === "parchment" ? "#9fb3c8" : "#f8fafc"} />
      <WinterForestFooter />
    </>
  );
}
