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
the personal face shape, the generic head is warped to it with a thin plate spline.

The camera model has perspective, because at arm length ears and jaw look clearly smaller than the nose. The head
shape comes from several views at once: every landmark goes where the lines of sight meet. The landmark positions
on the generic head (`B` in `head.json`) were found in 55 rendered views of it, a frontal view alone puts the
points next to the ears onto the cheeks.

The live view draws the grid of the fitted head over the camera picture, so a bad fit is visible at once.

The texture is built from a few kept pictures, at most one per 10 degrees of viewing direction. They are put
together again after every new picture, so a later change of the head shape can not shift older ones:

- every picture is aligned to the landmarks of the head, not only by its pose
- exposure differences are measured on the overlap and partly removed
- soft colours are averaged over all pictures, fine detail comes from the best picture only
- eyes, nose and mouth come from the portrait: the first step takes many frontal pictures and keeps the one with
  open eyes, a look into the camera, a relaxed mouth and no reflections. A better one later replaces it
- the eyes are drawn (`EYE_GLSL`), a picture of an eye always shows one fixed look. Colour, position of the lids and
  brightness come from the scan. The light on each eye is taken from the skin
  around it, a shining eye in the shadow looks uncanny. They look straight ahead
  and never move or blink, on purpose

There are two ways to scan. "Best pictures" works as described above. "Face by face" (`useFaces`) keeps no pictures:
every camera picture is rated for every point of the grid, and the faces it shows better than all pictures before
are taken over at once. The grid shows the state, orange is missing and green is captured well.

The beard line (`LOOKS`, `BEARD_GLSL`) lives on the generic head, so a look sits at the same place on every face. A
point is given by two angles as seen from the middle of the mouth, three for the cheek and three for the neck, both
sides are the same. The points can be dragged on the finished head, the line is stored with the head and kept for the
next scan.

Sharing builds a GLB file of the head (`buildGlb`). In the app it goes to the share menu of the phone
- at the end, parts that no picture shows get the colour of their neighbours

The engine starts loading when the screen opens. In the app the files are handed over once and then kept in
IndexedDB (`ENGINE_VERSION` in `scan.js`, change it when a file changes).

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
