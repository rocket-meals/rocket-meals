# Photo head scan

Static web page, no build step. `index.html` and `scan.js` are the whole app.

- `head.json`: clean generic head (skin and eyeballs) with texture coordinates and the positions of the 468
  MediaPipe face landmarks on it. Derived from the ICT-FaceKit `generic_neutral_mesh` of the USC Institute for
  Creative Technologies, MIT License, https://github.com/ICT-VGL/ICT-FaceKit. It contains no personal data.
- MediaPipe Tasks Vision (face landmarks, selfie segmentation) is loaded from jsDelivr and Google at runtime.
- The camera picture and the scan result never leave the device. The result is stored in IndexedDB.

How it works: the landmarks of every camera frame give the pose of the head. The first frontal frame also gives
the personal face shape, the generic head is warped to it with a thin plate spline. Every stable frame then
paints the texels of the head that it sees better (more frontal) than all frames before.
