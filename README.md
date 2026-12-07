# 🐉 Dragon Drift

A crazy 3D arcade racing game for the browser (desktop and phones).

- Drift around corners to charge blue → orange → purple boosts
- Smash crab monsters and plants, dodge spikes, buzz saws and exploding barrels
- Dragons fly over the track and spit fireballs at you
- Grab item boxes: rockets, triple rockets, spike bombs, nitro, shields and shockwaves
- Fill the SUPER meter and unleash superpowers you unlock by doing awesome things
- Earn coins to buy new vehicles, wheels, paint and upgrades
- 4 tracks: Jungle Jam, Crab Cove, Spike Canyon, Dragon Volcano

## Controls
- Keyboard: arrows/WASD drive, Space/Shift drift, E item, Q superpower, P pause
- Touch: on-screen buttons (auto gas is on by default)
- Gamepad: stick to steer, A gas, RB drift, X item, Y super

## Develop
```
npm install
npm run dev     # local dev server
npm run build   # production build into dist/
```
Built with three.js and Vite. All graphics are made from code and all sounds are synthesized with Web Audio.
Deployed to GitHub Pages by `.github/workflows/pages.yml` on every push to main.
