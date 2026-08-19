# Face Proctoring PoC - realtime head-pose detection

Standalone proof-of-concept validating whether [MediaPipe FaceLandmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker)
can reliably flag proctoring violations **live**, entirely in the browser, from a webcam feed:

- **Looking away** - head yaw/pitch beyond a configurable threshold
- **Face not visible** - no face detected in frame
- **Face out of frame** - a face is detected but extends outside a configurable "safe" capture
  window (e.g. only half the face is visible because the candidate drifted out of the webcam's view)
- **Multiple faces detected** - more than one face detected in frame

This app is fully decoupled from the rest of the monorepo: no auth, no interview session, no backend
calls. Nothing captured from the webcam ever leaves the browser. It exists purely to validate detection
accuracy and tune thresholds before porting the logic into the real product.

## Why MediaPipe's built-in pose output instead of manual OpenCV `solvePnP`

`FaceLandmarker`, when created with `outputFacialTransformationMatrixes: true`, returns a 4x4
transformation matrix per detected face - MediaPipe's own internally-computed head pose, functionally
equivalent to what a manual `cv.solvePnP(...)` call on the 2D landmarks would produce. We only need to
decode yaw/pitch/roll (Euler angles) from the rotation submatrix ourselves (see
[`src/facePose.ts`](src/facePose.ts)). This avoids pulling in OpenCV.js (~8-10MB wasm) just for
`solvePnP`, keeping the app smaller and detection fast enough to run on the main thread.

## Setup

```bash
npm install     # also runs `npm run setup:assets` via postinstall
npm run dev
```

Then open the printed local URL (e.g. `http://localhost:5173`) and grant camera access. `getUserMedia`
requires a secure context, but `localhost` is exempt from needing HTTPS.

If the wasm/model assets are ever missing or need refreshing, run:

```bash
npm run setup:assets
```

This copies the MediaPipe wasm runtime out of `node_modules/@mediapipe/tasks-vision/wasm` and downloads
`face_landmarker.task` from Google's model storage into `public/mediapipe/` (self-hosted; not fetched
from a CDN at runtime). These assets are gitignored since they're large binaries that can always be
regenerated with this script.

## Why bounding-box, not just face count, for "face out of frame"

MediaPipe still predicts a full 478-point face mesh even when part of the face is outside the
camera's field of view - it extrapolates the occluded geometry rather than reporting "no face". So
`faceLandmarks.length` alone can't tell you a face is half cropped off - it'll happily report 1 face
either way. Instead, [`src/facePose.ts`](src/facePose.ts) computes the normalized bounding box of all
478 landmarks per face; when part of the face is out of view, the extrapolated landmarks land near or
past the image edge ( `x`/`y` close to 0/1, or even outside that range), which pushes the bounding box
outside a configurable "safe" capture window (an inset margin from each edge). That's what flags
`FACE_OUT_OF_FRAME` - shown live as a dashed guide rectangle on the video (turns red when breached) and
as a red outline around the whole video panel.

## What's in the app

- **Webcam feed** with a capture-window guide rectangle overlay (dashed, turns red when breached).
- **Live readout**: face count, yaw/pitch/roll in degrees, and per-frame detection latency.
- **Violation state machine** ([`src/violationStateMachine.ts`](src/violationStateMachine.ts)): each
  violation type must be continuously true for a configurable "sustained" duration before it counts
  (filters out blinks/quick glances/detection noise), then a cooldown prevents re-firing too often
  while the condition persists.
- **On-screen warning banner** shown live while a violation is active, plus a **violation log** panel
  listing every time a violation actually fired (cooldown-gated), mimicking how a warning
  toast + backend event would fire in the real product.
- **Structured JSON logging** ([`src/violationStore.ts`](src/violationStore.ts)): every fired violation
  is recorded as `{ timestamp, violationType, yaw, pitch, faceCount }` (yaw/pitch are `null` when not
  applicable, e.g. for `FACE_NOT_VISIBLE`/`MULTIPLE_FACES_DETECTED`), persisted to `localStorage` so a
  page refresh doesn't lose the log, and downloadable as a single JSON file via the **Export JSON**
  button - ready to be inserted into a database once ported into the real product.
- **Tuning controls**: sliders for yaw/pitch thresholds and all sustained/cooldown durations, so you
  can adjust behavior live without touching code, and note down values that work well.

## Manual test plan

- Open the dev server, grant camera permission, confirm live video + capture-window overlay render smoothly.
- Turn your head left/right/up/down and confirm the yaw/pitch readout responds correctly, and that
  `LOOKING_AWAY` only fires past the threshold, after the sustained delay - not on quick glances.
- Move out of frame and confirm `FACE_NOT_VISIBLE` fires after its sustained delay, not on brief
  occlusion (e.g. a hand quickly passing in front of your face).
- Bring a second face into frame and confirm `MULTIPLE_FACES_DETECTED` fires.
- Slowly move sideways/up/down until only part of your face is visible and confirm `FACE_OUT_OF_FRAME`
  fires (dashed guide rectangle turns red, video panel gets a red outline) - not `LOOKING_AWAY`.
- Adjust the threshold sliders live and confirm behavior changes accordingly; note down values that
  feel right for real interview conditions (different lighting, webcam angles/positions, distance from
  camera).
- Keep an eye on the "Detect (ms)" readout and your OS/browser task manager to gauge CPU impact of
  running detection continuously - this informs whether the real product integration needs a Web
  Worker instead of running on the main thread.

## File layout

```
poc-face-proctoring/
  package.json
  vite.config.ts
  index.html
  scripts/setup-assets.mjs   # fetches/copies wasm + model into public/mediapipe (gitignored)
  public/mediapipe/          # face_landmarker.task + wasm assets (generated, gitignored)
  src/
    main.ts                   # bootstraps webcam + FaceLandmarker + render loop
    facePose.ts                # rotation-matrix -> yaw/pitch/roll math
    violationStateMachine.ts   # debounce/cooldown logic per violation type
    ui.ts                      # overlay drawing, readout, banner, tuning controls, log
    style.css
```

## Next step: product integration

Once thresholds/logic are validated here, the same TypeScript logic (pose math + state machine) is
meant to be ported into a `useFaceProctoring` hook in `prism-recruit-user-app`, wired into the existing
proctoring flow. See the project plan for the full integration design (new violation types, event
plumbing through the existing "basic proctoring" pipeline, report UI changes).
# poc-realtime-face-proctoring
