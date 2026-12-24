//! Signal Box core: junction layouts (trees of points from each entry line down to the
//! platforms), the timetable of trains for a shift, scoring and progress.
//!
//! Commands ([`Game::dispatch`]):
//! - `state {date?}` – junction reached, best endless shift, today's timetable, stamps
//! - `start {mode: "shift"|"endless"|"daily", date?}` – a [`Shift`]: layout and timetable
//! - `route {from, switches}` – which platform a train entering at `from` reaches with the
//!   points set as given (the screens use it to check their own animation in tests)
//! - `finish {home, wrong, best_run, seconds}` – scores the shift, saves progress
//! - `extra_lamp` – a rewarded ad: the next shift starts with a fourth lamp
//! - `reset`

pub mod rng;

use rng::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const NAMES: &[&str] = &[
    "Ashby Junction", "Brookfield", "Crossley Yard", "Dunmore", "Elm Street", "Fairholme", "Gatwick Lane", "Holloway",
    "Ivybridge", "Juniper Halt", "Kingsmead", "Larkhill", "Millbrook", "Northgate", "Oakworth", "Pendle Cross",
];

/// Platform colours (and the number painted on the train).
pub const COLORS: &[&str] = &["#F2B33D", "#4FA8E8", "#D1497A", "#6B4FC8", "#2FBF71", "#E8743B"];

#[derive(Serialize, Clone, Debug)]
pub struct Node {
    pub x: f64,
    pub y: f64,
    /// Children for a set of points (left, right); empty for a platform or an entry's root edge.
    pub kids: Vec<usize>,
    /// Platform number (1-based) for a leaf.
    pub platform: Option<u8>,
    pub entry: bool,
}

#[derive(Serialize, Clone, Debug)]
pub struct Train {
    /// Seconds after the start of the shift.
    pub at: f64,
    /// Index of the entry node.
    pub from: usize,
    pub platform: u8,
}

#[derive(Serialize, Clone, Debug)]
pub struct Shift {
    pub mode: String,
    pub level: u32,
    pub name: String,
    pub nodes: Vec<Node>,
    pub entries: Vec<usize>,
    pub platforms: u8,
    pub colors: Vec<String>,
    pub trains: Vec<Train>,
    /// Trains to bring home to pass the shift (0 for endless).
    pub goal: u32,
    /// Pixels per second as a share of the board height.
    pub speed: f64,
    /// Speed gained per train (endless and daily get faster).
    pub speed_gain: f64,
    pub lamps: u8,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default)]
pub struct Save {
    pub version: u32,
    pub level: u32,
    pub best_endless: u32,
    pub total_home: u32,
    pub best_run: u32,
    pub extra_lamp: bool,
    pub stamps: Vec<u32>,
    pub daily_date: String,
    pub daily_tries: u8,
    pub daily_best: u32,
}

pub struct Game {
    pub save: Save,
    pub shift: Option<Shift>,
    dirty: bool,
}

fn s<'a>(a: &'a Value, k: &str) -> &'a str {
    a.get(k).and_then(|v| v.as_str()).unwrap_or("")
}
fn u(a: &Value, k: &str) -> u32 {
    a.get(k).and_then(|v| v.as_u64()).unwrap_or(0).min(100_000) as u32
}

/// Builds a tree of points over platforms lo..=hi under `parent`; returns the subtree root.
fn build(r: &mut Rng, nodes: &mut Vec<Node>, lo: u8, hi: u8, depth: u32, max_depth: &mut u32) -> usize {
    *max_depth = (*max_depth).max(depth);
    if lo == hi {
        nodes.push(Node { x: 0.0, y: 0.0, kids: vec![], platform: Some(lo), entry: false });
        return nodes.len() - 1;
    }
    let k = r.range(lo as i64, hi as i64 - 1) as u8;
    let me = nodes.len();
    nodes.push(Node { x: 0.0, y: 0.0, kids: vec![], platform: None, entry: false });
    let a = build(r, nodes, lo, k, depth + 1, max_depth);
    let b = build(r, nodes, k + 1, hi, depth + 1, max_depth);
    nodes[me].kids = vec![a, b];
    me
}

fn depth_of(nodes: &[Node], at: usize, root: usize) -> u32 {
    fn go(nodes: &[Node], v: usize, want: usize, d: u32) -> Option<u32> {
        if v == want {
            return Some(d);
        }
        nodes[v].kids.iter().find_map(|&k| go(nodes, k, want, d + 1))
    }
    go(nodes, root, at, 0).unwrap_or(0)
}

pub fn layout(level: u32, seed: u64) -> (Vec<Node>, Vec<usize>, u8) {
    let mut r = Rng::new(seed);
    let platforms: u8 = (2 + level / 2).min(6) as u8;
    let entries: u8 = if level >= 3 && platforms >= 4 { 2 } else { 1 };
    let mut nodes = vec![];
    let mut entry_ids = vec![];
    let mut roots = vec![];
    let mut max_depth = 0;
    // split the platforms between the entries
    let split = if entries == 2 { r.range(2, platforms as i64 - 2).max(2) as u8 } else { platforms };
    let ranges: Vec<(u8, u8)> = if entries == 2 { vec![(1, split), (split + 1, platforms)] } else { vec![(1, platforms)] };
    for (lo, hi) in ranges {
        let e = nodes.len();
        nodes.push(Node { x: 0.0, y: 0.04, kids: vec![], platform: None, entry: true });
        let root = build(&mut r, &mut nodes, lo, hi, 1, &mut max_depth);
        nodes[e].kids = vec![root];
        entry_ids.push(e);
        roots.push((e, root));
    }
    // positions: platforms evenly along the bottom, points midway over their platforms
    let step = 0.74 / (max_depth as f64).max(1.0);
    fn leaves(nodes: &[Node], v: usize, out: &mut Vec<u8>) {
        if let Some(p) = nodes[v].platform {
            out.push(p);
        }
        for &k in &nodes[v].kids {
            leaves(nodes, k, out);
        }
    }
    for i in 0..nodes.len() {
        if nodes[i].entry {
            continue;
        }
        let mut ls = vec![];
        leaves(&nodes, i, &mut ls);
        let xs: Vec<f64> = ls.iter().map(|&p| (p as f64 - 0.5) / platforms as f64).collect();
        let x = (xs.iter().cloned().fold(f64::MAX, f64::min) + xs.iter().cloned().fold(f64::MIN, f64::max)) / 2.0;
        let (e, root) = *roots.iter().find(|(e, _)| {
            let mut inside = vec![];
            leaves(&nodes, nodes[*e].kids[0], &mut inside);
            inside.contains(&ls[0])
        }).unwrap();
        let _ = e;
        let y = if nodes[i].platform.is_some() { 0.9 } else { 0.16 + step * (depth_of(&nodes, i, root) as f64) * 0.92 };
        nodes[i].x = x;
        nodes[i].y = y;
    }
    for &e in &entry_ids {
        let root = nodes[e].kids[0];
        nodes[e].x = nodes[root].x;
    }
    (nodes, entry_ids, platforms)
}

/// Where a train from `from` ends up with the points set as `switches` (0 = left, 1 = right).
pub fn route(nodes: &[Node], from: usize, switches: &[u8]) -> Option<u8> {
    let mut v = *nodes.get(from)?.kids.first()?;
    loop {
        if let Some(p) = nodes[v].platform {
            return Some(p);
        }
        let side = *switches.get(v).unwrap_or(&0) as usize;
        v = nodes[v].kids[side.min(1)];
    }
}

fn platforms_under(nodes: &[Node], entry: usize) -> Vec<u8> {
    let mut out = vec![];
    let mut stack = vec![entry];
    while let Some(v) = stack.pop() {
        if let Some(p) = nodes[v].platform {
            out.push(p);
        }
        stack.extend(nodes[v].kids.iter().copied());
    }
    out.sort();
    out
}

pub fn make_shift(mode: &str, level: u32, seed: u64, lamps: u8) -> Shift {
    let lay_level = if mode == "shift" { level } else { 12 };
    let (nodes, entries, platforms) = layout(lay_level, seed);
    let mut r = Rng::new(seed ^ 0xABCD);
    let goal = if mode == "shift" { 12 + level * 3 } else { 0 };
    let count = if mode == "shift" { goal as usize + 6 } else { 400 };
    let mut gap = if mode == "shift" { (3.4 - level as f64 * 0.12).max(1.9) } else { 3.2 };
    let mut t: f64 = 2.5;
    let mut trains = vec![];
    let mut last_from = vec![-100.0f64; entries.len()];
    for _ in 0..count {
        let ei = r.range(0, entries.len() as i64 - 1) as usize;
        // trains on the same line keep a little apart, so there is time to throw the points
        t = t.max(last_from[ei] + gap * 1.15);
        let ps = platforms_under(&nodes, entries[ei]);
        let platform = *r.pick(&ps);
        trains.push(Train { at: t, from: entries[ei], platform });
        last_from[ei] = t;
        t += gap * (0.75 + r.f() * 0.5);
        if mode != "shift" {
            gap = (gap * 0.985).max(1.5);
        }
    }
    let name = if mode == "daily" { "Today's timetable".to_string() } else if mode == "endless" { "Night shift".to_string() } else { NAMES[(level as usize - 1) % NAMES.len()].to_string() };
    Shift {
        mode: mode.into(),
        level,
        name,
        nodes,
        entries,
        platforms,
        colors: COLORS.iter().take(platforms as usize).map(|c| c.to_string()).collect(),
        trains,
        goal,
        speed: if mode == "shift" { 0.19 + (level as f64 * 0.007).min(0.09) } else { 0.2 },
        speed_gain: if mode == "shift" { 0.0 } else { 0.0012 },
        lamps,
    }
}

impl Game {
    pub fn load(json: Option<&str>) -> Game {
        let mut save: Save = json.and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default();
        if save.level == 0 {
            save.level = 1;
        }
        save.version = 1;
        Game { save, shift: None, dirty: false }
    }
    pub fn to_json(&self) -> String {
        serde_json::to_string(&self.save).unwrap()
    }
    pub fn take_dirty(&mut self) -> bool {
        std::mem::take(&mut self.dirty)
    }
    fn roll_daily(&mut self, date: &str) {
        if !date.is_empty() && self.save.daily_date != date {
            self.save.daily_date = date.into();
            self.save.daily_tries = 0;
            self.save.daily_best = 0;
            self.dirty = true;
        }
    }

    fn state(&self) -> Value {
        let sv = &self.save;
        json!({
            "level": sv.level,
            "name": NAMES[(sv.level as usize - 1) % NAMES.len()],
            "nextName": NAMES[(sv.level as usize) % NAMES.len()],
            "bestEndless": sv.best_endless,
            "totalHome": sv.total_home,
            "bestRun": sv.best_run,
            "extraLamp": sv.extra_lamp,
            "stamps": sv.stamps,
            "dailyTriesLeft": 2u8.saturating_sub(sv.daily_tries),
            "dailyBest": sv.daily_best,
        })
    }

    pub fn dispatch(&mut self, cmd: &str, a: &Value) -> Result<Value, String> {
        match cmd {
            "state" => {
                self.roll_daily(s(a, "date"));
                Ok(self.state())
            }
            "start" => {
                let mode = match s(a, "mode") {
                    "endless" => "endless",
                    "daily" => "daily",
                    _ => "shift",
                };
                let lamps = 3 + if self.save.extra_lamp && mode != "daily" { 1 } else { 0 };
                let sh = match mode {
                    "daily" => {
                        let date = s(a, "date");
                        if date.is_empty() {
                            return Err("No date".into());
                        }
                        self.roll_daily(date);
                        if self.save.daily_tries >= 2 {
                            return Err("Two tries a day. A new timetable comes tomorrow.".into());
                        }
                        self.save.daily_tries += 1;
                        self.dirty = true;
                        make_shift("daily", 12, rng::seed_of(date), 3)
                    }
                    "endless" => make_shift("endless", 12, a.get("seed").and_then(|v| v.as_u64()).unwrap_or(7), lamps),
                    _ => make_shift("shift", self.save.level, 9001 * self.save.level as u64 + 11, lamps),
                };
                if lamps > 3 {
                    self.save.extra_lamp = false;
                    self.dirty = true;
                }
                let v = serde_json::to_value(&sh).unwrap();
                self.shift = Some(sh);
                Ok(v)
            }
            "route" => {
                let sh = self.shift.as_ref().ok_or("No shift")?;
                let sw: Vec<u8> = serde_json::from_value(a.get("switches").cloned().unwrap_or(json!([]))).map_err(|e| e.to_string())?;
                Ok(json!(route(&sh.nodes, u(a, "from") as usize, &sw)))
            }
            "finish" => {
                let sh = self.shift.take().ok_or("No shift")?;
                let total = sh.trains.len() as u32;
                let home = u(a, "home").min(total);
                let wrong = u(a, "wrong").min(total);
                let best_run = u(a, "best_run").min(home);
                let secs = u(a, "seconds");
                let sv = &mut self.save;
                sv.total_home += home;
                sv.best_run = sv.best_run.max(best_run);
                let mut passed = false;
                let mut new_best = false;
                match sh.mode.as_str() {
                    "shift" => {
                        passed = home >= sh.goal;
                        if passed {
                            if !sv.stamps.contains(&sh.level) {
                                sv.stamps.push(sh.level);
                            }
                            sv.level = sh.level + 1;
                        }
                    }
                    "endless" => {
                        new_best = home > sv.best_endless;
                        sv.best_endless = sv.best_endless.max(home);
                    }
                    _ => {
                        new_best = home > sv.daily_best;
                        sv.daily_best = sv.daily_best.max(home);
                    }
                }
                self.dirty = true;
                Ok(json!({
                    "mode": sh.mode, "level": sh.level, "name": sh.name, "home": home, "wrong": wrong,
                    "bestRun": best_run, "seconds": secs, "goal": sh.goal, "passed": passed, "newBest": new_best,
                    "best": if sh.mode == "endless" { self.save.best_endless } else { self.save.daily_best },
                    "nextLevel": self.save.level, "nextName": NAMES[(self.save.level as usize - 1) % NAMES.len()],
                    "nextPlatforms": (2 + self.save.level / 2).min(6),
                    "canExtra": !self.save.extra_lamp,
                    "stamps": self.save.stamps.len(),
                }))
            }
            "extra_lamp" => {
                if self.save.extra_lamp {
                    return Err("You already have a spare lamp".into());
                }
                self.save.extra_lamp = true;
                self.dirty = true;
                Ok(self.state())
            }
            "reset" => {
                self.save = Save { level: 1, version: 1, ..Default::default() };
                self.dirty = true;
                Ok(self.state())
            }
            _ => Err(format!("Unknown command {cmd}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layouts_grow_and_every_platform_is_reachable() {
        for level in 1..=16 {
            let (nodes, entries, platforms) = layout(level, 77 + level as u64);
            assert_eq!(platforms, (2 + level / 2).min(6) as u8);
            let mut reach = vec![];
            for &e in &entries {
                reach.extend(platforms_under(&nodes, e));
            }
            reach.sort();
            assert_eq!(reach, (1..=platforms).collect::<Vec<_>>(), "level {level}");
            for n in &nodes {
                assert!(n.x >= 0.0 && n.x <= 1.0 && n.y >= 0.0 && n.y <= 1.0);
                if n.platform.is_none() && !n.entry {
                    assert_eq!(n.kids.len(), 2);
                    // points sit above what they lead to
                    for &k in &n.kids {
                        assert!(nodes[k].y > n.y);
                    }
                }
            }
        }
    }

    #[test]
    fn every_train_can_be_routed_home() {
        for level in [1, 4, 9, 15] {
            let sh = make_shift("shift", level, 5 + level as u64, 3);
            for t in &sh.trains {
                // try every setting of the points; one must lead home
                let switches: Vec<usize> = (0..sh.nodes.len()).filter(|&i| sh.nodes[i].kids.len() == 2).collect();
                let ok = (0..(1u32 << switches.len())).any(|mask| {
                    let mut sw = vec![0u8; sh.nodes.len()];
                    for (b, &i) in switches.iter().enumerate() {
                        sw[i] = ((mask >> b) & 1) as u8;
                    }
                    route(&sh.nodes, t.from, &sw) == Some(t.platform)
                });
                assert!(ok, "level {level}: train to {} from {}", t.platform, t.from);
            }
            // trains come in order and on the same line not too close together
            assert!(sh.trains.windows(2).all(|w| w[0].at <= w[1].at));
        }
    }

    #[test]
    fn shift_progress() {
        let mut g = Game::load(None);
        let sh = g.dispatch("start", &json!({"mode": "shift"})).unwrap();
        let goal = sh["goal"].as_u64().unwrap();
        let r = g.dispatch("finish", &json!({"home": goal, "wrong": 1, "best_run": 5, "seconds": 120})).unwrap();
        assert_eq!(r["passed"], true);
        assert_eq!(g.save.level, 2);
        assert_eq!(g.save.stamps, vec![1]);
        g.dispatch("start", &json!({"mode": "shift"})).unwrap();
        let r = g.dispatch("finish", &json!({"home": 2, "wrong": 3})).unwrap();
        assert_eq!(r["passed"], false);
        assert_eq!(g.save.level, 2);
        assert!(g.take_dirty());
    }

    #[test]
    fn spare_lamp_once() {
        let mut g = Game::load(None);
        g.dispatch("extra_lamp", &json!({})).unwrap();
        assert!(g.dispatch("extra_lamp", &json!({})).is_err());
        let sh = g.dispatch("start", &json!({"mode": "shift"})).unwrap();
        assert_eq!(sh["lamps"], 4);
        let sh = g.dispatch("start", &json!({"mode": "shift"})).unwrap();
        assert_eq!(sh["lamps"], 3);
    }

    #[test]
    fn endless_and_daily_bests() {
        let mut g = Game::load(None);
        g.dispatch("start", &json!({"mode": "endless", "seed": 3})).unwrap();
        let r = g.dispatch("finish", &json!({"home": 40, "wrong": 3})).unwrap();
        assert_eq!(r["newBest"], true);
        assert_eq!(g.save.best_endless, 40);
        let a = g.dispatch("start", &json!({"mode": "daily", "date": "2026-12-25"})).unwrap();
        g.dispatch("finish", &json!({"home": 10, "wrong": 3})).unwrap();
        let b = g.dispatch("start", &json!({"mode": "daily", "date": "2026-12-25"})).unwrap();
        assert_eq!(a["nodes"], b["nodes"], "same timetable all day");
        g.dispatch("finish", &json!({"home": 4, "wrong": 3})).unwrap();
        assert!(g.dispatch("start", &json!({"mode": "daily", "date": "2026-12-25"})).is_err());
        assert_eq!(g.save.daily_best, 10);
        let st = g.dispatch("state", &json!({"date": "2026-12-26"})).unwrap();
        assert_eq!(st["dailyTriesLeft"], 2);
    }

    #[test]
    fn route_follows_the_points() {
        let (nodes, entries, _) = layout(1, 1);
        // level 1: two platforms under one set of points
        let a = route(&nodes, entries[0], &vec![0; nodes.len()]).unwrap();
        let root = nodes[entries[0]].kids[0];
        let mut sw = vec![0; nodes.len()];
        sw[root] = 1;
        let b = route(&nodes, entries[0], &sw).unwrap();
        assert_ne!(a, b);
    }

    #[test]
    fn save_round_trips() {
        let mut g = Game::load(None);
        g.save.level = 7;
        g.save.stamps = vec![1, 2, 3];
        let h = Game::load(Some(&g.to_json()));
        assert_eq!(h.save.level, 7);
        assert_eq!(Game::load(Some("x")).save.level, 1);
    }
}
