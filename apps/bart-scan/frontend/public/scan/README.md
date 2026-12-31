# Photo head scan

Static web page, no build step. `index.html` and `scan.js` are the whole app.

- `head.json`: clean generic head (skin and eyeballs) with texture coordinates and the positions of the 468
  MediaPipe face landmarks on it. Derived from the ICT-FaceKit `generic_neutral_mesh` of the USC Institute for
  Creative Technologies, MIT License, https://github.com/ICT-VGL/ICT-FaceKit. It contains no personal data.
- `engine/`: MediaPipe Tasks Vision 1.5.0 (WebAssembly) with the face landmark and the selfie multiclass model,
  Apache License 2.0. `.webviewjs` is JavaScript that Metro ships as a file. Nothing is fetched from a third
  party at runtime, same rule as `apps/frontend/app/public/paddleocr`.
- The camera picture and the scan result never leave the device. The result is stored in IndexedDB.

How it works: the landmarks of every camera frame give the pose of the head. The first frontal frame also gives
the personal face shape, the generic head is warped to it with a thin plate spline. Every stable frame then
paints the texels of the head that it sees better (more frontal) than all frames before.

## One engine, every platform

Same pattern as the text recognition of Rocket Meals.

- Browser: `HeadScanView/index.web.tsx` shows this page in an iframe, the page loads `engine/` itself.
- App: `HeadScanView/index.tsx` shows the packed page (`components/scanPageHtml.ts`) in a WebView and hands over
  the engine files, which ship as Metro assets, in base64 pieces.

Two camera modes, chosen by the page:

1. `video`: the page opens the camera itself. Smooth, the normal case.
2. `frames`: if that is not allowed, the app takes pictures with expo-camera and sends them to the page. Slower.
   Force it with `?camera=frames` (screen `/photo?camera=frames` in the web app).

After a change in `index.html`, `scan.js` or `head.json` run `yarn workspace bart-scan generate:scan`.
