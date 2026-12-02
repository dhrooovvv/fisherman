# Fish gliding and schooling fixes — 30 November 2026

- Fish physics runs at 30 Hz, but presentation used `alpha = 1`. This displayed held poses on faster screens. Rendering now interpolates position, yaw, pitch, bank and tail phase against the fixed simulation clock and its sub-tick remainder. Rendering does not advance physics. Pitch is filtered and bounded so slow depth changes do not abruptly tip fish upright.
- Fish-to-fish collision used full horizontal cylinder widths as soon as vertical ranges overlapped. Entering a neighbouring depth layer could produce a sideways correction exceeding half a metre. Collision and separation now use continuous ellipsoidal 3D body clearance; terrain and hull constraints remain active. Collision tests assert 3D body separation rather than the old cylinder assumption.
- Formation offsets could assign goals inside plants. Members now choose stable nearby open slots. A blocked short route can search another safe depth rather than indefinitely retrying a partial path. Returning to a depth after a boat passes no longer slows horizontal cruising unless the fish is actively navigating a recovery route.
- School formations align with the group's travel direction, retain loose lateral spacing and less independent wandering for cohesive species. Groups choose their next destination before bunching at the old one. Excursion targets move continuously instead of jumping every 17 seconds. Fish investigating bait are excluded from their school's centroid, so they cannot drag the group toward the hook.
- Catching rules, hook windows, resistance, tension, progression, models and water rendering were not changed.

## Measurement

`node scripts/benchmark-fish-glide.ts` simulates 60 seconds in the recorded 3,311-obstacle reef with a stationary trawler. A slow window is a five-second interval with less than 0.4 m horizontal travel, excluding intentionally hovering puffers. Reversals count consecutive achieved velocities over 0.04 m/s changing direction by over 120 degrees; this includes legitimate manoeuvres and is not a direct user-perceived stutter rate.

| measurement | before | after |
|---|---:|---:|
| slow windows | 29 | 21 |
| sharp velocity reversals | 101 | 38 |
| maximum per-step displacement | 0.718 m | 0.060 m |

These are one deterministic reef scenario, not a guarantee that fish will never pause. Additional regressions exercise narrow exits, passing fish, obstacles, all five moving hulls, independently distributed schools and temporary bait departures.

75 local tests, TypeScript checking and local Vite production build pass. Interpolation tests cover 60, 90, 120 and 144 Hz presentation. A live trawler view was inspected; 48 consecutive sampled rendered frames contained no held fish positions, with maximum rendered displacement 0.0074 m. The browser reported no console errors. Real-device mobile performance was not measured.

The separate real-reef attraction benchmark still produced 30/30 attractions, bites and timely hooks for each of perch, koi, bream and golden-hour carp. No Reddit checks or uploads were run.
