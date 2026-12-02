# Species attraction audit — 30 November 2026

## Findings

- Catchability is defined by the shared `SPECIES` registry (`perch`, `koi`, `bream`, `carp`), with `active` tracking living population membership. Identifiers match the rendered schools and catch meshes. There was no per-species bite-success probability to increase. Tang, anthias, parrotfish, teal reef fish, puffers and large decorative creatures remain excluded. Carp still requires golden hour in both eligibility and the bite state machine.
- A hard-coded `abs(y + 0.65) < 1.8` eligibility test excluded bottom-dwelling bream below -2.45 m. In the natural-depth baseline only 9/30 bream casts attracted a fish. Koi normally cruise near -0.48 m and avoid that cutoff.
- A bait intent overrode the destination but retained old school waypoints and a multi-second navigation planning grace timer. Fish could follow the old school route instead of the bait, then be released by the encounter's stalled-progress watchdog. Koi were also unreliable when independently tested at comparable positions in the actual reef (10/30 hooks), despite their apparent advantage in the starting area.
- Static obstacle repulsion could overpower a body-clear bait corridor. This disproportionately affected fish living near seabed vegetation. The old single-depth reachability check could not choose a safe layer above plants.
- School cruising speed and turn limits leaked into bait approaches. Bream retained a slower approach than koi even after leaving school cohesion.
- The central authored clearing includes koi and three decorative school types, which also makes orange fish appear more responsive. No population or decorative catchability changes were made.

## Fix

Use the same eligibility, adaptive radius, arrival checks and ordinary inspection timing for all ordinary catchable species. Reachability now checks actual seabed/surface clearance and a few bounded candidate layers, including the full vertical sweep. Clear direct corridors at another depth take priority over long seabed detours; bounded A* remains the fallback. Fish move into those layers through normal acceleration and collision constraints.

Bait attraction immediately cancels stale school navigation, without changing position, velocity or pose. Investigators use a shared 0.55 m/s base approach cruise and a minimum turn rate with existing curiosity, smooth acceleration and arrival deceleration. School cohesion is already suppressed during intentions. Only bait approaches skip static soft repulsion along a verified corridor; terrain/body collision checks remain active. Normal swimming, decorative behavior and reeling rules are preserved.

No fishing-state-machine, hook-window, tension, fight-rhythm, progression, model, water, audio or input changes were made in this pass. Carp keeps its longer inspection and golden-hour restriction.

## Comparable casts

Run `node scripts/benchmark-species-attraction.ts`. The fixture in `scripts/fixtures/reef-species.json` is the 3,311 obstacle snapshot exported from the current rendered reef after the vegetation increase. `FISHING_REEF` can point to another snapshot.

Each species runs 30 independent casts in each of three environments: deep open water, nearby low vegetation, and the actual reef snapshot (360 total). Trials reuse identical positions, distances, headings and size fractions across species, while retaining species-specific natural habitat depths. Each cast starts with a living fish in the simulation, includes casting and swimming, and uses a real encounter observation rather than an injected bite. Other fish are inactive to isolate the tested species and avoid attributing a koi bite to a perch test. Hook input follows the genuine bite after 0.3 seconds, so this measures encounter reliability rather than human reaction skill.

Actual-reef placements are selected for a clear shallow body corridor and valid starting habitat layers. Dense or inaccessible casts are not represented as well-placed casts. One outlying perch, bream and carp cast took longer than eight seconds, as recorded below; no fish was teleported to accelerate arrival.

| species | before attracted / casts | before bites | before hooks | after attracted / casts | after bites | after hooks | after bites ≤8 s | mean cast-to-bite |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| perch | 30/30 | 17 | 17 | 30/30 | 30 | 30 | 29/30 | 3.95 s |
| koi | 30/30 | 10 | 10 | 30/30 | 30 | 30 | 30/30 | 3.54 s |
| bream | 30/30 | 17 | 17 | 30/30 | 30 | 30 | 29/30 | 4.13 s |
| carp | 30/30 | 16 | 16 | 30/30 | 30 | 30 | 29/30 | 4.33 s |

All four species also achieved 30/30 attractions, bites and hooks in each controlled environment after the fix. Baseline failures and per-cast start/depth/target data are recorded in `species-attraction-results.json`. Baseline failures were no reachable attraction (especially deep bream), stalled/slow approach, and one carp arrival/inspection failure. The final comparable cohorts had no failed encounters. These are deterministic simulation results, not guaranteed human catch rates.

## Live and regression validation

A live pointer/keyboard cast at a visible perch in the populated reef bit at 2.70 s, hooked at 3.13 s and landed at 4.70 s. Fish identity #26 persisted through all transitions. No debug encounter injection or direct state edits were used.

A second live cast at an existing moss bream (#56) bit at 2.60 s after cast input, hooked at 3.05 s and landed at 6.83 s, preserving its identity throughout. Both live casts used the normal populated reef.

72 local tests, TypeScript checking and the local Vite production build pass. The live browser reported no console errors. No Reddit checks or uploads were run. Across all final comparable reef casts, maximum movement in one simulation update was under 0.024 m; a discontinuity guard rejects any step above 0.12 m.

Regression coverage includes 30 casts per species at natural depths, cancelling an old school path, smoothly climbing above low coral while collision-free, all decorative eligibility exclusions, and carp outside/inside golden hour. Reeling remains covered by the existing species-fight and cozy-balance suites.
