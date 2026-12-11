# George's Block Game

An 8×8 block puzzler built with three.js. No build step, no server, no dependencies to install.

## Play

Just open `index.html` in a browser (double-click it, or `file://` works — three.js is vendored in `vendor/`).

Optionally serve it:

```sh
python3 -m http.server 8000
# → http://localhost:8000
```

## Rules

- The 8×8 playfield starts **pre-seeded** with a few random shapes from the library.
- You get **3 random shapes** in the tray below the board.
- **Drag** a shape onto the board — it only lands where it doesn't overlap anything.
- Place all 3 and the tray **refills** with 3 new random shapes.
- Fill a full **row or column** and it **explodes**: +20 per line.
- Every block you place scores **+3** per square.
- Game over when **none** of your 3 shapes fit anywhere on the board.
- High scores are stored locally in your browser (`localStorage`) — no server involved.

## Shape library

3×3 · 2×2 · L-shape · 4×1 · 5×1 · 3×2 · diagonal · 6×1

## Controls

- **Mouse / touch:** drag shapes from the tray onto the grid.
- 🔊 toggles sound · **New** restarts at any time.

## Files

```
index.html      page structure + overlays (menu / game over)
css/style.css   dark neon theme
js/game.js      all game logic + three.js rendering
vendor/         three.js r149 (UMD build, works from file://)
```