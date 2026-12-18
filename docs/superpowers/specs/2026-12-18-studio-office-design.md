# Studio office redesign

**Status:** approved by the owner ("the rest sounds good build"), 2026-12-18.

## Why

The Studio home page puts all 23 desks in one dark ring. Their name tags pile on top of each other and 23
cards run along the bottom, so it reads as clutter. The owner sent a screen recording of another creator's
agent office as the look he wants: a bright office floor with glass rooms, a stream down the middle, figures
at desks, glowing arcs between desks that work together, and status cards underneath. He also wants the
original particle intro back as the opening, and the social media desks moved into their own office.

## What he gets

1. **Opening.** Every fresh visit plays the original particle intro from the classic world: the swirl pulls
   into the glowing ring and the greeting types out ("Good evening, sir…"). Enter (button, key or tap)
   bursts the ring and fades into the office; Skip intro goes straight in. A link to a desk (`#career`) skips
   it. "Replay entry" replays it.
2. **Main office.** A light floor inside dark window walls with a night skyline. A stream with plants runs
   down the middle aisle. Central Intel (Jarvis) is the big room at the far end. Glass rooms line both sides,
   one per desk, each with a desk, chair, screen, plant and figure: Planner, Coach, School, Wallet, Career,
   Trader, Watchdog, Maker, Sales & Support, Business Money, Rules, and the **Social Media** room.
3. **Social office.** Tapping the Social Media room (or the Social tab) takes him to a second floor built
   the same way: the Librarian (voice guide and memory) at the far end, and rooms for Scout, Writer,
   Reviewer, Editor, Producer, TikTok numbers (Analyst), Community, Newsletter, Deals (sponsors) and Ads,
   plus a **Main office** room that goes back.
4. **Arcs.** Glowing arcs over the rooms show hand-offs between desks in the same office (Scout → Writer
   → Reviewer → Editor → Producer, Planner ↔ Jarvis…). A hand-off to a desk in the other office ends at that
   office's door room.
5. **Tapping.** Tapping a figure, its name tag or its card zooms the camera to that desk and opens its side
   panel, the same panels as today. A desk that needs him shows a blinking dot on its tag and a pulsing
   ring on its floor.
6. **Less on screen.** Name tags show only the desk's name; its status line appears when it's selected,
   hovered or needs him. The cards at the bottom show only the current office's desks, as two rows of
   status cards with the desk's color, scrolling sideways on a phone.
7. **Tabs.** "Main office" and "Social" tabs at the top switch floors.

## Goals, non-goals, anti-goals

- Goals: readable on his phone in portrait first, and on a wide screen; every desk reachable in two taps.
- Non-goals: no change to any desk's page, data or rules; the classic world page stays as it is; no custom
  3D avatar files (the figures are simple shapes built in code; files he makes later could replace them).
- Anti-goals: copying the other creator's avatars or art; anything that posts, sends or spends; a scene so
  heavy the phone stutters.

## Approaches considered

- **Rebuild the room inside the existing Studio code (chosen).** Keep the desk list, live facts, panels,
  cards and camera easing; replace the ring with two office floors built from simple shapes; move the
  intro's particle code into its own small file that draws on an overlay canvas. Least risk to the desks.
- Load the intro by reusing the classic world's whole scene file: drags in its terrain and figures. Rejected.
- A 2D page of rooms instead of 3D: loses the look he asked for. Rejected.

## Left to the builder

Exact room sizes, colors, camera angles and the skyline drawing, judged from screenshots at phone and
wide sizes; the figure's shape (original, not the reference's avatar).
