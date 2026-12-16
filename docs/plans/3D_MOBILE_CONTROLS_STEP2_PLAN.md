# 3D Mobile Controls — Step 2 Plan

Status: Proposed, 2026-12-16
Scope: 3D Third Person (2.5D Adventure) and 3D First Person mobile controls.
2D Classic, game rules, combat, and networking are out of scope.

## Step 1 status

Step 1 is implemented in this branch:

- The centered five-button row is gone.
- A compact D-pad is docked to the lower-left edge.
- A larger FIRE button is docked to the lower-right edge.
- The previous actions are preserved: up = forward, left/right = turn, down = STOP
  in 2.5D and BACK in first person, right = fire.
- Controls still rise above the current quiz block, but only at the screen edges.
- The empty middle band stays clear of controls.
- Touching the dead space inside the D-pad footprint no longer starts a
  first-person look drag.
- First-person follow-up: the D-pad is compacted to 44–48 CSS px buttons with a
  56–60 CSS px FIRE button, sized in CSS pixels so it does not keep growing on
  wider windows. Direction labels (HOLD/BACK) are removed in first person, the
  FIRE label remains, and the backing plate is tighter.

Step 1 deliberately preserves the old tank-style movement. This plan is the
next, behavioral step: a true directional left-thumb stick with a compact
right-thumb action cluster.

## Goal

Replace the D-pad and STOP button with one small circular movement control and
one fire button:

```text
┌────────────────────────────┐
│ HUD                        │
│                            │
│          world             │
│                            │
│   (stick)           (fire) │
│   move               shoot │
│                            │
│ quiz / answers             │
└────────────────────────────┘
```

The stick should mean **press in the direction you want to go**, not
"left/right turns and up/down moves". It must feel natural in a maze, occupy no
more space than Step 1, and be usable at the same time as FIRE.

## Why this is more than a visual control change

Today `player.viewAngle` drives several different things at once:

- the direction of forward movement in 2.5D;
- the 2.5D chase camera orientation;
- the first-person look/aim direction;
- firing and line-of-sight helpers that read the player angle.

In first person, movement, look, and aim are naturally the same direction. In
2.5D they are not. If a stick sets a camera-relative direction and the camera
keeps rotating behind the character, pushing sideways creates a feedback loop:
the character turns, the camera follows the new heading, and "right" becomes a
curve.

Step 2 must therefore separate:

- **camera/aim yaw** (what the view faces and what firing helpers use);
- **character heading** (which way the body is drawn);
- **move vector** (where the stick currently wants the character to go).

Keep `viewAngle` as the camera/aim yaw for existing helpers unless an audit
finds a specific caller that needs the new heading.

## Target interaction model

| Input | 3D Third Person | 3D First Person |
|---|---|---|
| Left stick | Camera-relative move vector; character turns to face the move direction and walks forward | Move forward/back and strafe relative to the current view |
| Right-side drag | Optional horizontal camera orbit; does not turn the character by itself | Look yaw (yaw-only is enough for the planar levels) |
| FIRE | Fire at the current aim target / direction | Fire along the center look ray |
| Release stick | Immediate stop; no STOP button | Immediate stop; no STOP button |
| Keyboard/mouse | Existing bindings stay available | Existing bindings stay available |

### Movement math

1. Read the stick offset, apply a **15% dead zone**, clamp to the stick radius,
   and normalize so a diagonal push has the same speed as a cardinal push.
2. Convert to a world-plane vector using the current camera/aim yaw:
   - up = camera forward;
   - right = camera right;
   - down/left = the opposite directions.
3. In 2.5D, set the target character heading to the move-vector angle, turn
   toward it at a bounded rate (roughly 720–900°/s for a responsive turn), and
   move at `baseSpeed × stickMagnitude × existing modifiers`.
4. In first person, keep the character facing the look yaw and move along the
   view-relative vector. A backward stick push walks backward; it does not spin
   the character around.
5. Run all existing wall, monster, and pickup collision checks unchanged. A
   zero or dead-zoned stick is an immediate stop.
6. Keep the current speed modifiers (slow, haste, freeze aura, etc.) and weapon
   cooldowns; this is an input-layer change, not a combat rebalance.

### 2.5D camera rule

The 2.5D camera must not auto-yaw just because the character changed heading.
It follows the player's position from its current yaw and keeps the same
height, FOV, wall avoidance, and framing rules. A deliberate right-side drag
may rotate that yaw later. Avoid automatic recentering while the stick is held,
because that recreates the feedback loop described above.

If camera orbit is not included in the first analog cut, the stick still works
because it is camera-relative; the camera simply keeps its current orientation.

## Joystick and button design

### Movement stick

- Fixed-base joystick for the first release: it is easier to discover than an
  invisible floating zone and simpler to test.
- Base diameter: ~104–112 px; thumb knob: ~44–52 px.
- Base at 30–35% opacity when idle, stronger while active; the knob returns to
  center on release and the base fades back.
- Activate on pointer-down in the left-thumb zone and continue tracking while
  the pointer is held, even if the thumb leaves the base circle. Use pointer
  capture or touch identifiers.
- Dead zone 15%, radial clamp, and a bounded output vector. No direction snapping
  unless playtesting shows it is needed.
- Anchor it with the same quiz-safe bottom calculation as Step 1, but allow it
  to touch the left edge. Do not park it in the middle of the view.
- A left-handed mirror option can swap the stick and fire button later; it is
  not required for the first analog release.

### Fire button

- Reuse the Step 1 large lower-right button (72–80 px target).
- Tap/hold semantics stay exactly as firing works today; do not change the
  firing queue or attack cooldown.
- It must accept a second pointer while the stick is held.

### Visibility

- Show touch controls only for coarse-pointer/touch devices, or provide a
  manual toggle. Desktop keyboard/mouse gets keyboard hints instead of a large
  on-screen D-pad.
- Fade or hide controls whenever a modal/menu is open, and always clear the
  stick state when input is blocked.
- Keep the safe-area rule: controls sit above `quizTop` and never on the quiz
  answer buttons. The `quizTop` calculation already exists in
  `InputHandler3D._getControlRects()`.

## Input architecture

### `InputHandler3D`

Add a single stick state, independent of the fire queue:

```js
this.moveStick = {
  pointerId: null,
  active: false,
  baseX: 0,
  baseY: 0,
  x: 0,
  y: 0,           // normalized, dead-zoned
  magnitude: 0
};
```

`getMovementIntent()` should return a movement carrier that can express both
current and future modes:

```js
{
  forward: number,      // -1..1
  strafe: number,       // -1..1 (used by touch / first-person)
  moveX: number,        // optional world-plane vector for 2.5D
  moveZ: number,
  turnRadians: number,  // camera/aim look delta
  fire: number
}
```

The first implementation can keep the existing `forward`/`turnRadians` fields
and add `strafe` or a precomputed vector, so keyboard paths keep working while
the touch path is rolled out behind a flag.

Pointer handling requirements:

- one pointer ID owns the stick; a different pointer may hold FIRE;
- right-side drag owns the look pointer;
- release, cancel, window blur, tab hide, overlay opening, and game-mode change
  all clear the stick and look state;
- never chip a look drag if its pointer starts inside the stick footprint or on
  the FIRE button;
- prevent scrolling/zooming on the canvas, but do not prevent unrelated UI
  buttons outside the control zones.

### `Renderer3D` / `RendererThreeJS`

- Replace `get3DControlLayout()` with a layout that returns the stick base
  rect/circle and the fire button. Keep a clearly named legacy D-pad fallback
  during rollout.
- Draw the stick base/knob and fire button on the same 2D canvas as the HUD.
  The stick and fire should use the existing control visual language; no HTML
  overlay is needed.
- Keep the current `_drawControlsOverlay()` call but make it draw the analog
  layout when that mode is active.

### Game movement and camera

- In the game loop, consume the stick vector before the current
  `movementDirection` calculation. Keep the existing collision and speed
  calculation path shared.
- Add a visual facing angle for the character model in 2.5D. Do not use that
  visual heading for the chase camera or firing helpers.
- Change the 2.5D camera only enough to stop it auto-yawing from the character's
  visual heading; it still follows the player's position.
- In first person, movement should use view-relative forward/strafe vectors,
  while firing continues to use the existing center aim ray.

## Testing plan

### Pure/unit-level

- Stick vector conversion: dead zone, cardinal directions, diagonals, full
  magnitude, and clamping.
- Camera-relative vector conversion at 0°, 90°, 180°, and 270°.
- Safe-area layout: default quiz, tall comprehension quiz, and discipleship grid.

### Browser tests

- **Move in all four directions:** drag the stick up/down/left/right in 2.5D;
  verify world displacement follows the camera-relative direction, not
  character heading feedback.
- **Release stops:** release the stick (and cancel/blur) and verify zero drift.
- **Diagonal speed:** diagonal movement is not faster than cardinal movement.
- **Camera stability:** pushing left/right does not rotate the 2.5D camera.
- **First person:** left-stick forward/back/strafe, right-side look drag, and
  simultaneous FIRE; release stops cleanly.
- **Multi-touch:** stick + fire, stick + look; no lost pointer state.
- **Overlay safety:** opening the menu or a story pause clears input; controls
  never overlap the quiz option rectangles.
- **Keyboard regression:** the existing keyboard paths still move, turn, look,
  and fire.
- **Legacy D-pad fallback:** if the flag is used, Step 1's D-pad still passes the
  existing tests.

The existing five-control assertions in `scripts/test-three-view-modes.mjs`
and any test that calls `get3DControlLayout()` will be replaced by analog-layout
assertions once the new controls are enabled by default.

### Real-device gate

Test on a real mid-range phone in portrait and landscape:

- left-thumb reach without covering the character;
- stick dead zone and diagonal control;
- simultaneous stick + fire;
- first-person look drag does not trigger when touching the stick or fire;
- quiz answer buttons remain tappable;
- no browser scroll, zoom, or stuck input after app switching.

## Rollout plan

1. **Input and layout behind a flag.** Add the stick state, analog layout, and
   pointer tracking behind a touch-only flag (for example
   `?controls=stick`). Keep Step 1's D-pad as the default.
2. **2.5D movement and camera decoupling.** Wire the camera-relative move
   vector, visual heading, and non-yawing chase camera. Verify keyboard
   regression and both pointer and touch paths.
3. **First-person dual-stick.** Wire left-stick forward/strafe, right-drag
   look, and fire; verify collisions and aiming.
4. **Enable by default for touch.** Keep the D-pad as a fallback setting for one
   release, then remove duplicated legacy touch branches.
5. **Optional polish.** Camera orbit drag, floating-stick mode, left-handed
   mirror, haptics, and control-size preference.

## Acceptance criteria

- The center of the screen is free of movement controls in both 3D modes.
- A single left thumb can move in any camera-relative direction; stopping needs
  no separate button.
- Holding the stick sideways does not cause the 2.5D camera to chase its own
  orientation.
- FIRE remains independently usable while moving; first-person look works
  alongside movement.
- The stick and FIRE never overlap quiz/answer hit areas.
- Keyboard/mouse behavior is no worse than before; 2D Classic is untouched.
- Existing 3D budgets (draw calls, triangles, 30 fps) are unaffected by the
  input/layout change.
- Real-phone checks pass before the new layout becomes the default.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| Camera-relative movement feels wrong if the camera auto-yaws | Decouple camera yaw from visual heading; keep the camera stable while the stick is held; add deliberate orbit only after the core works. |
| Players expect left/right stick to turn the old camera | Short in-game control hint on first use; retain keyboard controls and a D-pad fallback during rollout. |
| Multi-touch state leaks (stuck walking/firing) | Pointer IDs, pointer capture, explicit clear on release/cancel/blur/overlay/mode change, and automated multi-touch tests. |
| Firing/aim helpers depend on the old player angle | Audit every `player.viewAngle` consumer; keep camera/aim yaw semantics, add a separate visual heading only where needed. |
| Controls overlap quiz answers on tall prompts | Reuse the dynamic `quizTop` safe-area calculation and add the comprehension/discipleship layout cases to tests. |
| Stick blocks the first-person look zone | Give the stick its own left-side footprint and explicitly exclude it from the look zone, as Step 1 already does for the D-pad. |

## Open questions before implementation

1. Should the chase camera have right-side drag orbit in the first analog
   release, or only cardinal stick movement first?
2. Fixed joystick base or floating activation anywhere in the left thumb zone?
3. Should the existing keyboard A/D bindings rotate the camera only, or also
   remain character turning in 2.5D?
4. How should auto-aim in 2.5D interact with camera yaw once visual heading is
   independent?
5. Is a left-handed-controls setting needed in the first release?

Resolve these with a short flagged prototype and a phone review before changing
the default controls.
