# George's Block Game — Plan

- [x] Set up project structure with three.js (vendored r149 UMD, no build step)
- [x] Create 8x8 playfield grid
- [x] Implement shape library (8 different shapes: sq3, sq2, ell, bar4, bar5, rect, diag, bar6)
- [x] Add drag-and-drop mechanics for shapes (raycasting + ghost preview)
- [x] Implement collision detection (isPlaceable + validity tinting)
- [x] Add row/column clearing with explosion effect (particles + emissive flash)
- [x] Implement scoring system (+3/block, +20/line)
- [x] Add high score system with localStorage (top 10, name prompt)
- [x] Add game over detection (no tray shape fits anywhere)
- [x] Style and polish the UI (dark neon theme, HUD, menu/game-over overlays, SFX)
- [x] Headless smoke test — all checks pass (drag & drop, line clear, game over, persistence, file:// load)

## Notes
- Works from `file://` with no server or build step.
- Smoke test at `/tmp/george-smoke/smoke.js` (puppeteer-core + system Chrome).
- Key fix during testing: `slotPos()` now projects a point on an actual tray mesh
  (group origin could fall in a gap between cells, causing raycast misses).
- `debugFindSpot` prefers spots that don't complete a line, keeping tests deterministic.