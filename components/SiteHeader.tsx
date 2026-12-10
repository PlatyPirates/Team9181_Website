import SiteHeaderShell from "./SiteHeaderShell";
import HeaderAccount from "./HeaderAccount";

// Fully static: the account button is filled in by the browser (see HeaderAccount).
export default function SiteHeader() {
  return <SiteHeaderShell account={<HeaderAccount />} />;
}
