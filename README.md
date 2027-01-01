# Air String

**[Play Air String in your browser](https://pranjal1247.github.io/air-string/)**

A full-window piano you play with your hands, a mouse or touch. The camera, tracking and audio stay on the device. No microphone, recording, frame uploads, keys or backend.

## Run locally

Use Node 22.12+ or Node 24 and a recent desktop Firefox, Chrome or Edge. From the folder containing `package.json`, run

```sh
npm ci
npm run dev
```

Open the local URL that Vite prints. On Windows, `npm.cmd` also works in PowerShell. Camera access requires localhost, a loopback address or HTTPS.

## Play

- **Start camera** and allow video. Face the camera in even light, with both wrists and fingertips visible. Controls fade while you play. Move the pointer or tap to show them.
- **If you see your video without fingertip lights**, hold up an open hand with the wrist in view. Air String automatically retries through a canvas. After a couple of seconds, select **Try compatibility mode** to run the detector directly on the playing video. It keeps the same camera stream. Stop and restart the camera to return to the default mode.
- **Pluck** by sweeping a fingertip through a string in either direction. Sweep faster for more volume, or strum across a bank.
- **Make** a string by touching thumb, index and middle tips together on each hand away from the beads. Separate the pinches, then open your hands. You can release one end and keep holding the other.
- **Tune** by pinching a bead. The other end stays anchored. Shorter is higher. Pluck with the free hand, then stretch the ringing string.
- **Without a camera**, drag through strings to play and drag a bead to tune. Hold still for 360 ms on empty space, then drag to draw, or Shift-drag. After Clear you can draw the first string immediately.
- **Keys** 1–8 play strings in order. M mutes, F toggles fullscreen, C clears, D restores the eight-string demo and Ctrl/Cmd+Z undoes an edit. The layout resets on reload.

## Adjust the response

Open **How to play**. Raise **Pinch sensitivity** above 40% if a three-tip pinch is hard to close. Lower it for accidental grabs. Reduce **Hand smoothing** from 55 ms toward 0 for faster response, or increase it to steady jitter. Fast motion already gets less filtering. These two settings are saved locally.

The worker targets 30 updates/s, skips stale frames and reduces its input width on slow machines. To trade detail for lower processing cost, reduce `capture.inferenceWidth` in [camera.js](src/camera.js). For missed soft strokes, lower `stroke.minSpeed` in [strokes.js](src/strokes.js). To reduce playback latency, use wired headphones or built-in speakers.

Pitch uses a fixed 16∶9 stage so resizing retains the tuning. The [length curve](src/geometry.js) has an offset to make short strings easier to tune. It gives the demo a G major triad and C add9. Each attack starts on the nearest semitone and follows continuous pitch changes thereafter.

## Verify and rebuild

```sh
npm test
npm run test:browser
npm run build
npm run preview
```

The first command runs deterministic gesture and geometry tests. The browser suite builds the app, tests dev and preview on loopback ports 5173 and 4173, and uses installed Chrome. For Edge, set `AIR_BROWSER=msedge`. For Firefox, run `npx playwright install firefox` once and set `AIR_BROWSER=firefox` (in PowerShell, `$env:AIR_BROWSER = 'firefox'`). The tests use a simulated stream, real MediaPipe inference and Web Audio. They cover distant hands, stalled video notifications, blank bitmaps, slow results and switching detectors. Test physical lighting, tracking speed and speaker latency with your own camera.

Development and build run `npm run assets` automatically. It copies the pinned WASM from npm and checks the included model and 20 individual piano samples. It downloads missing or damaged files and verifies SHA-256. The browser tests also fetch a Google test image once into `.cache`. If setup fails, restore network access, run `npm run assets` and retry. Production files are in `dist/`.

## GitHub Pages

Pushes to `main` run the unit tests, build the app and deploy `dist/` through the [Pages workflow](.github/workflows/pages.yml). Run `npm run test:pages` to check the public site in your selected test browser with a simulated camera.

The visual reference is [the muted reel by @alapanxart and @alapanx](https://www.instagram.com/reel/DhlTF3mprmZ/). Piano notes are from [Alexander Holm’s Salamander Grand Piano via Tone.js](https://github.com/Tonejs/audio/blob/efd8296360f9526e379bfbe5c1698ff54d6a1d34/salamander/README), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Source files are unchanged. Playback skips leading silence, adjusts gain and transposes notes. See [credits and licenses](public/credits.txt) for all sources.
