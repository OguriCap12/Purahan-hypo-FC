# HYPO FC

Live: https://hypo-fc.vercel.app

**HYPO FC – Football Management & Auction Game.** An original football management and squad-building game: player selection, formations, player stats, match simulation, tournaments and cinematic 3D match moments. Teams in the game include Purahan Hypo FC and Atharv Hypothesis FC.

- Lineup editor with formations, tactics and OVR ratings
- Player stats cards
- Match simulation with live 2D view, commentary, tournament stats
- 3D cutscenes (Three.js, loaded only on the match page) with a canvas fallback

The game is `public/index.html`. The 3D cutscenes are a separate module: source in `cine/src`, built into `public/cine/cine.js` with `node cine/build.mjs` (needs esbuild and fflate), with players, movements and pictures as compact files beside it. Credits for them are in `public/cine/CREDITS.txt`. Every push to `main` deploys automatically on Vercel.

## Legal

HYPO FC is an unofficial, non-commercial fan game. It is not affiliated with FIFA, EA SPORTS or any league, club or player. Real player names appear only as a fan tribute, and their ratings are made up. No real badges, kits, logos or photos are used. three.js is MIT-licensed, and the Barlow fonts use the SIL Open Font License.
