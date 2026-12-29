import { card, muted } from "../styles";

const STEPS: [device: string, how: string][] = [
  ["iPhone and iPad", "In Safari, tap Share, then Add to Home Screen."],
  ["Android", "In Chrome, open the ⋮ menu, then Install app or Add to Home screen."],
  ["Computer", "In Chrome or Edge, click the install icon at the right end of the address bar. If it isn't there, look for Install in the browser's menu."],
];

/** How to install the Calendar. Not shown inside the installed app. */
export default function InstallCard() {
  return (
    <section id="install" className={`${card} scroll-mt-24 p-5 lg:col-span-2 [@media(display-mode:standalone)]:hidden`}>
      <h2 className="font-display text-xl font-extrabold text-[color:var(--p-text)]">Get the Calendar app</h2>
      <p className={`mt-2 text-sm ${muted}`}>
        Just the calendar, full screen, with its own icon on your phone or computer. Swipe between months, answer events, and see your calendar even with
        no connection. <a href="/calendar-app" className="font-semibold text-[color:var(--p-accent)] underline">Open it here</a>, then install it from there. You sign in once.
      </p>
      <dl className="m-0 grid grid-cols-1 gap-4 text-sm md:grid-cols-3">
        {STEPS.map(([device, how]) => <div key={device}><dt className="font-semibold">{device}</dt><dd className={`m-0 mt-1 ${muted}`}>{how}</dd></div>)}
      </dl>
    </section>
  );
}
