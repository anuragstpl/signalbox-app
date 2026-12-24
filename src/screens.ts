// Signal Box: title, the shift (throw the points so each train reaches its own platform),
// the shift report, settings.
import titleSvg from "./title.svg.txt?raw";
import { afterRound } from "./kit/adplan";
import { core } from "./kit/core";
import { icon } from "./kit/icons";
import { Loop, Stage, rr } from "./kit/loop";
import { keepAwake, rewardedReady, showRewarded } from "./kit/native";
import { askIfDue, noteGoodMoment } from "./kit/review";
import { settingsScreen } from "./kit/settings";
import { sfx, vibrate } from "./kit/sound";
import { go, h, sheet, svg, toast, type Screen } from "./kit/ui";

interface Node {
  x: number;
  y: number;
  kids: number[];
  platform: number | null;
  entry: boolean;
}
interface Train {
  at: number;
  from: number;
  platform: number;
}
export interface Shift {
  mode: "shift" | "endless" | "daily";
  level: number;
  name: string;
  nodes: Node[];
  entries: number[];
  platforms: number;
  colors: string[];
  trains: Train[];
  goal: number;
  speed: number;
  speed_gain: number;
  lamps: number;
}
interface State {
  level: number;
  name: string;
  nextName: string;
  bestEndless: number;
  totalHome: number;
  bestRun: number;
  extraLamp: boolean;
  stamps: number[];
  dailyTriesLeft: number;
  dailyBest: number;
}
interface Report {
  mode: Shift["mode"];
  level: number;
  name: string;
  home: number;
  wrong: number;
  bestRun: number;
  seconds: number;
  goal: number;
  passed: boolean;
  newBest: boolean;
  best: number;
  nextLevel: number;
  nextName: string;
  nextPlatforms: number;
  canExtra: boolean;
  stamps: number;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const err = (e: unknown) => toast(String((e as Error).message || e));
const INK = "#0F1E36";

// ---- Title -----------------------------------------------------------------------------

export function titleScreen(): Screen {
  let root: HTMLElement;
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen", style: { paddingTop: "0" } });
      return root;
    },
    async mounted() {
      const st = await core<State>("state", { date: today() }).catch(() => null);
      root.append(
        h("div", { class: "title-art", style: { position: "relative" } }, svg(titleSvg), h("button", { class: "icon-btn", "aria-label": "Settings", html: icon.gear, style: { position: "absolute", right: "16px", top: "calc(var(--top) + 12px)" }, onclick: () => go(settings()) })),
        h("div", { class: "sign" }, h("h1", {}, "Signal Box")),
        h("p", { class: "muted", style: { fontSize: "18px", marginTop: "12px" } }, "Throw the points. Every train to its own platform, and never two on one track."),
        h("div", { class: "spacer" }),
        h(
          "div",
          { class: "col" },
          h("button", { class: "btn primary wide", id: "btn-shift", onclick: () => (sfx.tap(), start("shift")) }, `Start shift · Junction ${st?.level ?? 1}`),
          h("div", { class: "row" }, h("button", { class: "btn grow", onclick: () => start("endless") }, st?.bestEndless ? `Night shift · best ${st.bestEndless}` : "Endless night shift"), h("button", { class: "btn grow", onclick: () => start("daily") }, `Timetable · ${st?.dailyTriesLeft ?? 2} left`)),
        ),
      );
    },
    back: () => false,
  };
}

function settings(): Screen {
  return settingsScreen({
    about: "Signal Box is a game about running a railway junction: throw the points so each train reaches its own platform. It is free and shows ads from Google AdMob.",
    privacy: "anuragstpl.github.io/signalbox/privacy",
    onReset: async () => void (await core("reset")),
    back: () => go(titleScreen()),
    backIcon: icon.back,
  });
}

async function start(mode: Shift["mode"]): Promise<void> {
  try {
    const sh = await core<Shift>("start", { mode, date: today(), seed: Date.now() % 100000 });
    go(shiftScreen(sh));
  } catch (e) {
    err(e);
  }
}

// ---- The shift -------------------------------------------------------------------------

interface Moving {
  t: Train;
  a: number; // from node
  b: number; // to node
  d: number; // px travelled on this segment
  flash: number;
}

export function shiftScreen(sh: Shift): Screen {
  const nodes = sh.nodes;
  const sw: number[] = nodes.map(() => 0);
  const switches = nodes.map((n, i) => (n.kids.length === 2 ? i : -1)).filter((i) => i >= 0);
  let clock = 0;
  let next = 0;
  let moving: Moving[] = [];
  let home = 0;
  let wrong = 0;
  let run = 0;
  let bestRun = 0;
  let thrown = 0;
  let lamps = sh.lamps;
  let maxLamps = sh.lamps;
  let continued = false;
  let ended = false;
  let paused = false;
  let speed = sh.speed;
  let flashes: Array<{ x: number; y: number; t: number; ok: boolean }> = [];
  let stage: Stage;
  let loop: Loop;
  const els: Record<string, HTMLElement> = {};

  const P = (i: number) => {
    const pad = 26;
    return { x: pad + nodes[i].x * (stage.w - pad * 2), y: 18 + nodes[i].y * (stage.h - 70) };
  };
  const segLen = (a: number, b: number) => {
    const A = P(a);
    const B = P(b);
    return Math.hypot(B.x - A.x, B.y - A.y);
  };

  const hud = () => {
    els.count.textContent = sh.goal ? `${home} of ${sh.goal} home` : `${home} trains home`;
    els.lamps.replaceChildren(...Array.from({ length: maxLamps }, (_, i) => h("i", { class: i < lamps ? "" : "out" })));
    const up = sh.trains.slice(next, next + 3);
    els.queue.replaceChildren(
      h("span", { class: "muted", style: { fontSize: "13px", fontWeight: "600" } }, "NEXT"),
      ...up.map((t) => {
        const side = sh.entries.length > 1 ? (t.from === sh.entries[0] ? "Left " : "Right ") : "";
        const c = sh.colors[t.platform - 1];
        return h("div", { class: "q" }, h("b", { style: { background: c, color: t.platform <= 2 ? INK : "#fff" } }, String(t.platform)), `${side}${Math.max(0, t.at - clock).toFixed(0)}s`);
      }),
    );
  };

  const tap = (e: PointerEvent) => {
    if (ended || paused) return;
    const p = stage.at(e);
    let best = -1;
    let bd = 44;
    for (const i of switches) {
      const q = P(i);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best < 0) return;
    sw[best] = 1 - sw[best];
    thrown++;
    sfx.tick();
    vibrate(8);
    els.hint.style.opacity = "0";
  };

  const end = async () => {
    if (ended) return;
    ended = true;
    loop.stop();
    keepAwake(false);
    try {
      const r = await core<Report>("finish", { home, wrong, best_run: bestRun, seconds: Math.round(clock) });
      await afterRound();
      go(reportScreen(r, thrown, maxLamps - lamps));
    } catch (e) {
      err(e);
      go(titleScreen());
    }
  };

  const lampOut = async () => {
    if (lamps > 0) return;
    if (continued || !rewardedReady()) return void end();
    paused = true;
    const v = await sheet(h("div", { class: "col" }, h("h2", {}, "All lamps out"), h("p", { class: "muted" }, `${home} trains home so far. Relight one lamp and keep the shift going?`)), [
      { label: "Watch an ad: relight a lamp", value: "ad", kind: "reward" },
      { label: "End the shift", value: "end" },
    ]);
    if (v === "ad" && (await showRewarded())) {
      continued = true;
      lamps = 1;
      paused = false;
      hud();
    } else void end();
  };

  const step = (dt: number) => {
    if (paused || ended) return draw();
    clock += dt;
    speed += sh.speed_gain * dt;
    while (next < sh.trains.length && sh.trains[next].at <= clock) {
      const t = sh.trains[next++];
      moving.push({ t, a: t.from, b: nodes[t.from].kids[0], d: 0, flash: 0 });
      sfx.whistle();
    }
    const px = speed * stage.h * dt;
    for (const m of moving) {
      m.d += px;
      let len = segLen(m.a, m.b);
      while (m.d >= len) {
        const node = nodes[m.b];
        if (node.platform !== null) {
          const q = P(m.b);
          if (node.platform === m.t.platform) {
            home++;
            run++;
            bestRun = Math.max(bestRun, run);
            sfx.good();
            flashes.push({ x: q.x, y: q.y, t: 1, ok: true });
          } else {
            wrong++;
            run = 0;
            lamps--;
            sfx.bad();
            vibrate(60);
            flashes.push({ x: q.x, y: q.y, t: 1, ok: false });
          }
          (m as Moving & { done?: boolean }).done = true;
          hud();
          break;
        }
        m.d -= len;
        m.a = m.b;
        m.b = node.kids[sw[m.b] ?? 0];
        len = segLen(m.a, m.b);
      }
    }
    moving = moving.filter((m) => !(m as Moving & { done?: boolean }).done);
    flashes = flashes.filter((f) => (f.t -= dt * 1.5) > 0);
    if (Math.floor(clock * 2) !== Math.floor((clock - dt) * 2)) hud();
    if (lamps <= 0) void lampOut();
    else if (sh.goal && home >= sh.goal) void end();
    else if (next >= sh.trains.length && moving.length === 0) void end();
    draw();
  };

  const draw = () => {
    const c = stage.ctx;
    c.clearRect(0, 0, stage.w, stage.h);
    c.lineCap = "round";
    c.lineJoin = "round";
    // sleepers and tracks
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      n.kids.forEach((k, side) => {
        const A = P(i);
        const B = P(k);
        const active = n.entry || n.kids.length < 2 || sw[i] === side;
        c.strokeStyle = "#3A4A66";
        c.lineWidth = 12;
        c.beginPath();
        c.moveTo(A.x, A.y);
        c.lineTo(B.x, B.y);
        c.stroke();
        c.strokeStyle = active ? "#E9DFC8" : "#5B6B86";
        c.lineWidth = active ? 4.5 : 3;
        c.stroke();
      });
    }
    // platforms
    for (const n of nodes) {
      if (n.platform === null) continue;
      const q = P(nodes.indexOf(n));
      const w = Math.min(54, (stage.w - 52) / sh.platforms - 8);
      c.fillStyle = sh.colors[n.platform - 1];
      rr(c, q.x - w / 2, q.y, w, 44, 8);
      c.fill();
      c.fillStyle = n.platform <= 2 ? INK : "#fff";
      c.font = `800 26px "Barlow Condensed", sans-serif`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(String(n.platform), q.x, q.y + 23);
    }
    // entries
    for (const e of sh.entries) {
      const q = P(e);
      c.fillStyle = "#22385C";
      rr(c, q.x - 18, q.y - 12, 36, 18, 5);
      c.fill();
    }
    // points
    for (const i of switches) {
      const q = P(i);
      const k = P(nodes[i].kids[sw[i]]);
      const ang = Math.atan2(k.y - q.y, k.x - q.x);
      c.fillStyle = INK;
      c.strokeStyle = "#F2B33D";
      c.lineWidth = 4;
      c.beginPath();
      c.arc(q.x, q.y, 20, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.save();
      c.translate(q.x, q.y);
      c.rotate(ang);
      c.strokeStyle = "#F2B33D";
      c.lineWidth = 3.5;
      c.beginPath();
      c.moveTo(-8, 0);
      c.lineTo(9, 0);
      c.moveTo(3, -6);
      c.lineTo(9, 0);
      c.lineTo(3, 6);
      c.stroke();
      c.restore();
    }
    // trains
    for (const m of moving) {
      const A = P(m.a);
      const B = P(m.b);
      const len = Math.max(1, Math.hypot(B.x - A.x, B.y - A.y));
      const f = Math.min(1, m.d / len);
      const x = A.x + (B.x - A.x) * f;
      const y = A.y + (B.y - A.y) * f;
      c.save();
      c.translate(x, y);
      c.rotate(Math.atan2(B.y - A.y, B.x - A.x) - Math.PI / 2);
      c.fillStyle = sh.colors[m.t.platform - 1];
      c.strokeStyle = INK;
      c.lineWidth = 3;
      rr(c, -12, -30, 24, 34, 10);
      c.fill();
      c.stroke();
      c.restore();
      c.fillStyle = m.t.platform <= 2 ? INK : "#fff";
      c.font = `800 17px "Barlow Condensed", sans-serif`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      const th = Math.atan2(B.y - A.y, B.x - A.x) - Math.PI / 2;
      c.fillText(String(m.t.platform), x + 13 * Math.sin(th), y - 13 * Math.cos(th));
    }
    for (const fl of flashes) {
      c.globalAlpha = fl.t;
      c.strokeStyle = fl.ok ? "#2FBF71" : "#FF5A4E";
      c.lineWidth = 5;
      c.beginPath();
      c.arc(fl.x, fl.y + 22, 30 + (1 - fl.t) * 30, 0, Math.PI * 2);
      c.stroke();
      c.globalAlpha = 1;
    }
  };

  const leave = () => {
    paused = true;
    void sheet(h("div", { class: "col" }, h("h2", {}, "Leave the signal box?"), h("p", { class: "muted" }, "This shift will end now.")), [
      { label: "Keep going", value: "stay", kind: "primary" },
      { label: "End the shift", value: "end" },
    ]).then((v) => {
      if (v === "end") void end();
      else paused = false;
    });
    return true;
  };

  return {
    banner: false,
    render() {
      els.count = h("div", { class: "big", style: { fontFamily: "var(--head)", fontWeight: "800", fontSize: "26px", lineHeight: "1" } }, "");
      els.lamps = h("div", { class: "lamps", role: "img", "aria-label": "Signal lamps left" });
      els.queue = h("div", { class: "queue" });
      els.hint = h("div", { class: "hint" }, "Tap the points to switch");
      return h(
        "div",
        { class: "screen play" },
        h(
          "div",
          { class: "hud" },
          h("button", { class: "icon-btn", "aria-label": "Pause", html: icon.pause, onclick: leave }),
          h("div", { class: "grow" }, h("div", { class: "eyebrow" }, sh.mode === "shift" ? `Junction ${sh.level} · ${sh.name}` : sh.name), els.count),
          els.lamps,
        ),
        h("div", { class: "board", onpointerdown: tap }, h("canvas", { "aria-label": "Track diagram" }), els.hint),
        els.queue,
      );
    },
    mounted(root) {
      stage = new Stage(root.querySelector("canvas")!, () => {
        draw();
        const first = switches[0];
        if (first !== undefined) {
          const q = P(first);
          els.hint.style.left = `${Math.min(stage.w - 160, q.x + 28)}px`;
          els.hint.style.top = `${q.y - 12}px`;
        }
      });
      const first = switches[0];
      if (first !== undefined) {
        const q = P(first);
        els.hint.style.left = `${Math.min(stage.w - 160, q.x + 28)}px`;
        els.hint.style.top = `${q.y - 12}px`;
      }
      setTimeout(() => (els.hint.style.opacity = "0"), 6000);
      keepAwake(true);
      hud();
      loop = new Loop(step);
      loop.start();
      (window as unknown as Record<string, unknown>).__shift = {
        state: () => ({ clock, home, wrong, lamps, next, moving: moving.length, ended, goal: sh.goal }),
        // autopilot: before a train reaches a set of points, set it towards the train's platform
        auto: (mistakes = 0) => {
          let slips = mistakes;
          const towards = (v: number, p: number): number => {
            const under = (n: number): number[] => (nodes[n].platform !== null ? [nodes[n].platform!] : nodes[n].kids.flatMap(under));
            return under(nodes[v].kids[0]).includes(p) ? 0 : 1;
          };
          const tick = () => {
            if (ended) return;
            // the train closest to each set of points decides it
            const claim = new Map<number, { p: number; d: number }>();
            for (const m of moving) {
              const left = segLen(m.a, m.b) - m.d;
              let v = m.b;
              let dist = left;
              while (nodes[v].platform === null) {
                const cur = claim.get(v);
                if (!cur || dist < cur.d) claim.set(v, { p: m.t.platform, d: dist });
                v = nodes[v].kids[towards(v, m.t.platform)];
                dist += 9999;
              }
            }
            for (const [v, c] of claim) {
              let want = towards(v, c.p);
              if (slips > 0 && c.d < 40) {
                want = 1 - want;
                slips--;
              }
              if (sw[v] !== want) {
                sw[v] = want;
                thrown++;
              }
            }
            setTimeout(tick, 80);
          };
          tick();
        },
      };
    },
    leave() {
      loop?.stop();
      stage?.dispose();
    },
    back: leave,
  };
}

// ---- Report ----------------------------------------------------------------------------

function stat(v: string | number, label: string) {
  return h("div", { class: "stat" }, h("b", {}, String(v)), h("span", {}, label));
}

export function reportScreen(r: Report, thrown: number, lost: number): Screen {
  return {
    banner: true,
    render() {
      const mins = `${Math.floor(r.seconds / 60)}:${String(r.seconds % 60).padStart(2, "0")}`;
      const extra = r.canExtra
        ? h("button", {
            class: "btn reward wide",
            id: "btn-lamp",
            html: `${icon.ad} Watch an ad: a spare lamp next shift`,
            onclick: async (e: Event) => {
              if (!rewardedReady()) return toast("No ad is ready yet. Try again in a moment.");
              if (await showRewarded()) {
                try {
                  await core("extra_lamp");
                  sfx.good();
                  toast("A spare lamp for your next shift");
                  (e.target as HTMLElement).closest("button")?.remove();
                } catch (x) {
                  err(x);
                }
              }
            },
          })
        : "";
      const n = Math.max(4, r.nextLevel);
      const shift = r.mode === "shift";
      return h(
        "div",
        { class: "screen" },
        h(
          "div",
          { class: "report" },
          h("div", { class: "eyebrow" }, shift ? `Shift report · ${r.name}` : r.mode === "daily" ? "Today's timetable" : "Night shift"),
          h("h1", {}, `${r.home} trains home`),
          h("p", { style: { fontWeight: "600", marginTop: "4px" } }, shift ? (r.passed ? "Junction cleared. The next one is busier." : `You needed ${r.goal}. Try the junction again.`) : r.newBest ? "A new best!" : `Your best is ${r.best}.`),
        ),
        h("div", { class: "stats", style: { marginTop: "12px" } }, stat(mins, "shift length"), stat(thrown, "switches thrown"), stat(lost, lost === 1 ? "lamp lost" : "lamps lost")),
        shift
          ? h(
              "div",
              { class: "card", style: { marginTop: "12px" } },
              h("h3", { style: { marginBottom: "10px" } }, "Junctions worked"),
              h(
                "div",
                { class: "stamps" },
                Array.from({ length: 4 }, (_, k) => {
                  const lv = n - 3 + k;
                  const cls = lv < r.nextLevel ? "done" : lv === r.nextLevel ? "now" : "locked";
                  return h("div", { class: `stamp ${cls}` }, String(lv), h("small", {}, cls === "done" ? "Done" : cls === "now" ? "Next" : "Locked"));
                }),
              ),
              h("p", { class: "muted", style: { fontSize: "14px", marginTop: "10px" } }, `Next: ${r.nextName}, ${r.nextPlatforms} platforms.`),
            )
          : "",
        h("div", { class: "spacer" }),
        h("div", { class: "col" }, extra, h("button", { class: "btn primary wide", id: "btn-next", onclick: () => start(r.mode === "daily" ? "shift" : r.mode) }, shift ? (r.passed ? "Next shift" : "Try again") : r.mode === "endless" ? "Another night" : "Start a shift"), h("button", { class: "btn wide", onclick: () => go(titleScreen()) }, "Back to the box")),
      );
    },
    mounted() {
      if (r.passed) {
        sfx.great();
        if (r.wrong === 0) noteGoodMoment();
        askIfDue(4);
      }
    },
    back: () => (go(titleScreen()), true),
  };
}
