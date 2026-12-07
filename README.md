# DD2 Elemental Rumble — Standalone Rotation & Lane Planner

A zero-dependency static HTML/CSS/JS website that displays all **500 Elemental Rumble rotations (2024–2032)** across all **40 maps** with exact seeded lane elements and exports crisp PNG sheets — **no Dungeon Defenders II game files required**.

## Features
- **All 40 pre-extracted minimaps & official in-game elemental/core icons** (`assets/maps/`, `assets/icons/`).
- **Exact `SeededRand` lane prediction** running in JavaScript (`app.js`), matching `ElementalMegaSpawnDirectorComponent.UpdateElementalData`.
- **One-click PNG export** for the full 5-map rotation sheet OR any individual map (using HTML5 `<canvas>`).
- **Interactive controls:** jump by rotation `#`, date picker, Current/Next shortcuts, full 500-rotation searchable schedule modal, element highlighting across all 5 maps, hover tooltips (weaknesses, immunities, Elite mutators), and live custom-seed testing.

## How to Run
1. **Double-click `index.html`** — works directly over `file://` (uses `data.js` + `assets_inline.js` so PNG export works even without a local server).
2. **Or host anywhere** (GitHub Pages, Netlify, Cloudflare Pages, or locally with `python -m http.server 8080`) — over HTTP it loads `assets/maps/*.png` and `assets/icons/*.png` directly without loading `assets_inline.js`.
