# Small animations and VFX

The user prefers maneki-vfx for future small animations and visual effects.

- The project-local authoring skill is `.agents/skills/maneki-vfx/SKILL.md`. Read it and the relevant references before planning an effect.
- This game runs in Three.js, not Godot. Maneki's JSON compiler and runtime require Godot 4.7 or later and cannot play directly in this game.
- Use its effect examples, timing, palette and layer design as the authoring reference. Implement the approved effect in the existing Three.js renderer, or export suitable assets from a separate Godot authoring project when that workflow is available. Keep the provenance clear; adapted effects are not the native Maneki runtime.
- Do not install the Godot addon into this web project or change engines. Keep browser performance, existing water rendering and gameplay intact.
- The project-local skill is installed; Godot is not installed on PATH and rendering with Maneki has not been verified. Do not claim it has been rendered until a real render has been checked.
- Do not run Reddit checks, playtests or uploads unless the user explicitly requests them. Local checks and browser previews are fine.
