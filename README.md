# Signal Box

A railway puzzle game for Android and iOS. Trains roll in from the lines at the top, each
coloured and numbered for its platform. Tap the points to switch them and steer every train
home before it reaches the wrong platform: three wrong arrivals and the signal lamps go out.
Each junction is busier than the last, with more platforms, more points and faster
traffic. There is an endless night shift for a high score and a daily timetable, the same
for every player.

Free, with ads from Google AdMob: a banner on menu screens only (never during a shift), an
optional video to relight a lamp or carry a spare into the next shift, and an occasional
full-screen ad between shifts (never in the first three, at most every third).

Built with [Tauri 2](https://tauri.app): a Rust core shared by Android and iOS, and an
HTML/TypeScript interface drawn on canvas.

## Layout

| Path | What |
| --- | --- |
| `crates/signalbox-core` | Junction layouts (trees of points over the platforms), timetables, routing, scoring, progress (with tests) |
| `src-tauri` | One `core` command into the Rust rules, and the progress file |
| `src/screens.ts` | Title, the shift, the shift report |
| `src/kit` | Shared game kit: ads (banner, rewarded, interstitial pacing), sound, screens, loop |
| `plugins/mobilekit` | Native side (Kotlin/Swift): AdMob, safe-area insets, system bars, rating prompt |
| `scripts/smoke` | Emulator smoke test and store screenshot run |

## Build

```sh
npm ci
cargo test --manifest-path crates/signalbox-core/Cargo.toml
npm run tauri android build -- --debug --apk --target aarch64
```

## Privacy

See [PRIVACY.md](PRIVACY.md). No account, no permissions; progress stays on the phone.
