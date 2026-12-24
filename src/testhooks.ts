// Hooks for the emulator smoke test and store screenshots.
import { core } from "./kit/core";
import { go, wait } from "./kit/ui";
import { titleScreen } from "./screens";

type W = Window & Record<string, any>;
async function until(f: () => boolean, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (f()) return true;
    await wait(100);
  }
  return false;
}
const text = () => (document.querySelector("#app .screen") as HTMLElement | null)?.innerText.slice(0, 400) ?? "";

export function installTestHooks(): void {
  const w = window as W;
  w.__g = {
    core,
    text,
    go: { title: () => go(titleScreen()) },
    /** Plays a shift with the autopilot; `mistakes` wrong switches on purpose; stop after `secs` if > 0. */
    async autoShift(mode: "shift" | "endless" | "daily" = "shift", mistakes = 0, secs = 0) {
      w.__shift = null;
      go(titleScreen());
      await until(() => !!document.querySelector("#btn-shift"));
      const b = mode === "shift" ? document.querySelector("#btn-shift") : [...document.querySelectorAll("button")].find((x) => x.textContent?.includes(mode === "endless" ? "ight shift" : "Timetable"));
      (b as HTMLElement).click();
      if (!(await until(() => !!w.__shift))) return "no shift";
      w.__shift.auto(mistakes);
      if (secs > 0) {
        await wait(secs * 1000);
        return JSON.stringify(w.__shift.state());
      }
      if (!(await until(() => !!document.querySelector("#btn-next") || !!document.querySelector(".sheet"), 400000))) return "no report: " + text();
      const sh = document.querySelector(".sheet");
      if (sh) (sh.querySelectorAll("button")[1] as HTMLElement).click();
      await until(() => !!document.querySelector("#btn-next"), 15000);
      await wait(600);
      return text();
    },
  };
}
