# Cozy fishing balance — 29 November 2026

## What actually failed

The previous state machine ended an ordinary encounter when an early input buffer expired (about 150 ms), offered no second bite after a missed hook, and snapped immediately at tension 1. Holding always accumulated substantial tension, including on perch. In a baseline of 40 casts per species with the same imperfect-input policy, line breaks accounted for 15/40 perch hooks, 31/39 koi hooks, 28/30 bream hooks and 12/13 carp hooks. Short hook windows additionally lost 10 bream and 27 carp encounters. There is no random catch-success roll in either version.

## Changes

- Keep the existing real-fish attraction, path reachability and adaptive radius. Remove investigator abandonment and give committed fish priority over newly arriving candidates. One short nibble cue per investigator at most before the genuine bite; no recurring sine-wave false bites.
- Ordinary windows: perch 2.1–2.5 s, koi 1.8–2.25 s, bream 1.5–2 s, shortened by individual size. Existing hidden assistance extends them slightly. Carp remains faster at 0.55–0.85 s and still requires golden hour.
- Ordinary early taps expire harmlessly. A missed first ordinary bite keeps the same fish interested, raises the float and allows one further bite. A second miss releases it naturally through the existing cooldown path. No fish is created or teleported to the bait.
- Normal and perfect hooks both succeed. Hooks 7–26 simulation ticks into the real bite earn a modest head start, lower initial stamina and 8% faster reeling; ordinary hooks need no perfect timing.
- Lower species-dependent tension growth and retain size, runs, resistance and recovery. Healthy tension (0.08–0.8) earns 18% faster progress; brief releases lose very little distance.
- Show/sound danger above 0.88 tension. Pressure above 1 must persist for a grace period: perch 1.1 s, koi 0.8 s, bream 0.8 s, carp 0.6 s. Releasing clears accumulated strain. First three common catches gain 0.3 s extra grace, gentler pressure and faster progress.
- Slack must persist for 3–4.5 s depending on species; reeling removes slack promptly. Common mistakes can be corrected; indefinite holding against a large carp or abandoning the reel still loses it.
- Reuse existing submerged bobber, bite splashes, sounds, rod/line animation, actual-fish identity and catch reveal. No rendering, model, progression or core-control changes.

## Repeatable measurement

Run `node scripts/benchmark-fishing.ts` locally; `FISHING_TRIALS=40` reproduces a smaller cohort. The default runs 200 casts per species. Each cast uses an existing visible fish at a randomized 0.7–2.5 m from the bait, with varied size, heading and personality. This is open navigable water, not every placement in the live reef. No fish is spawned during a cast.

The same policy is used for every species: 0.22–1.12 s reaction latency, tension decisions spaced 0.2–0.6 s apart and occasional distracted holds of 0.8–1.5 s. It reads only current tension, not future runs. The cohort starts after five catches, so these results do not depend on first-catch assistance. These are simulated-player outcomes, not established human success rates.

| species | casts | bite within 5 s | bite within 8 s | hooks | missed hooks | breaks | landed / hooked | mean bite wait | mean fight | mean encounter |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| perch | 200 | 162 | 200 | 200 | 0 | 0 | 100% | 3.67 s | 2.31 s | 6.64 s |
| koi | 200 | 144 | 200 | 200 | 0 | 20 | 90% | 3.88 s | 4.59 s | 9.13 s |
| bream | 200 | 135 | 200 | 200 | 0 | 41 | 80% | 4.13 s | 5.86 s | 10.65 s |
| carp | 200 | 142 | 200 | 116 | 84 | 35 | 70% | 4.15 s | 7.65 s | 9.16 s |

Durations begin when the bait settles; the cast animation adds 0.8 s. Fight averages include failed fights. Perch is intentionally slightly more forgiving than the 95% target in this cohort; actual player rates need human playtesting. Full counts and baseline results are in `fishing-balance-results.json`.

## Validation

65 local tests pass, including natural identity and removal, all species/sizes, retries, bounded false bites, normal/perfect hooks, warning recovery, slack, first catches, golden-hour restriction, schooling and boat progression. Typecheck and local Vite production build pass. No Reddit checks or uploads were run.

Live browser check on the actual reef, through pointer aim and keyboard controls: existing koi #53 bit at 2.58 s after cast, received a normal hook at 3.18 s and landed at 6.30 s. The same identity persisted from bite to catch; its reveal reported 35 cm and 0.77 kg. No debug encounter injection or direct state edits were used. The scene was visually inspected after the catch.

## Design references

Animal Crossing informed the clearly distinct submerged-bobber/sound cue rather than copying its early-input punishment: https://play.nintendo.com/news-tips/tips-tricks/fishing-new-horizons-tips-and-tricks/

Dredge informed the reward-for-good-timing approach rather than replacing the existing controls with its minigames: https://www.gamedeveloper.com/design/trawling-in-the-deep-how-black-salt-games-made-spooky-fishing-rpg-i-dredge-i- and https://dredge.wiki/guide/minigames/

Webfishing informed the relaxed baseline and species-varied encounters; no claim is made that it uses this tension algorithm: https://store.steampowered.com/app/3146520/WEBFISHING/
