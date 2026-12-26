# Space Brinjal

Low-poly procedural space exploration game built with **zero-dependency WebGL2 + ES Modules** — runs directly in any modern browser and ports cleanly to **Android** via Capacitor / WebView / TWA.

## Features
- **Custom Sci-Fi Spaceship Shader:** Non-indexed angular diamond/wedge hull with procedural **barycentric cyan/blue glowing border shading** (`fwidth` anti-aliased edge + inner halo + pulsing energy), recessed twin engine housings, dynamic plasma exhaust cones, and spark trail particles.
- **Infinite Low-Poly Terrain:** Chunk-streamed around the ship using seeded **2D Perlin noise**, **fBm**, **ridged multifractal noise**, and domain warping. Flat-shaded facets with teal valleys, dusty plum/burgundy ridges, frosty alpine peaks, alien flora clusters, and atmospheric horizon fog.
- **Cosmic Backdrop:** Gradient sky dome (navy zenith → dusty teal → golden-peach horizon), twinkling starfield, geometric constellation lines, giant low-poly faceted ringed planet with shadow-receiving concentric rings, and orbiting moons.
- **HDR Bloom & Tone Mapping:** Two-pass separable Gaussian blur bloom + ACES filmic tone mapping (graceful `RGBA8` fallback for older mobile GPUs).
- **Free 3rd-Person Exploration Camera:** Smooth chase camera behind the spaceship with drag-to-orbit, scroll zoom, terrain clearance hover, banking/pitch response, dynamic boost FOV, and touch controls for Android.

## Controls
| Input | Action |
|---|---|
| `W` / `S` or `↑` / `↓` | Thrust / Brake |
| `A` / `D` or `←` / `→` | Turn & Bank |
| `Space` / `C` | Ascend / Descend |
| `Shift` | Hyper Boost |
| Mouse Drag / Wheel | Orbit Camera / Zoom |
| `N` | Toggle Day / Night (Tron Mode) |
| `R` | Reset Ship & Camera |
| `H` | Toggle HUD |

On touch devices (Android/mobile), a virtual joystick + ascend/descend/boost buttons appear automatically.

## Run Locally
```powershell
python -m http.server 8000
```
Then open `http://localhost:8000` in Chrome, Edge, Firefox, or Safari.

## Project Structure
```text
index.html
src/
  styles.css
  main.js
  gl/
    glUtils.js       # WebGL2 context, shader compile/link helpers
    postprocess.js   # HDR bloom + ACES tone mapping + vignette
  math/
    mat4.js          # Vector & 4x4 matrix math
    noise.js         # Seeded 2D Perlin, fBm, ridged noise, domain warp
  world/
    sky.js           # Sky dome, stars, constellations, ringed planet, moons
    terrain.js       # Infinite chunked low-poly terrain & alien flora
    spaceship.js     # Low-poly wedge hull + barycentric border shader + thrusters
  game/
    controller.js    # Flight physics, 3rd-person camera, keyboard/mouse/touch
    hud.js           # Telemetry, seed regeneration, help toggle
```

## Android Porting Notes
Because the renderer uses pure WebGL2 with zero build-time dependencies, you can wrap this folder directly into an Android APK/AAB using **Capacitor** (once Node.js is installed):
```bash
npm init -y
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init "Space Brinjal" "com.spacebrinjal.app" --web-dir .
npx cap add android
npx cap open android
```
