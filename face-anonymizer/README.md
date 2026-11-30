# Face Anonymizer

## Contents

- `index.html` — the Face Anonymizer page, published at https://chetools.github.io/muse/face-anonymizer/

The app detects faces in an uploaded picture, locates the eyes, nose, mouth and face oval of each face, and covers each face with an ellipse that can be tuned, moved, resized, or added by hand. Cover styles are solid fill, blur, and pixelation, and the anonymized picture is exported at full resolution as a PNG or JPG file.

Detection and editing run locally in the browser. The face-detection library (MediaPipe) is loaded from a content delivery network (CDN) at runtime; the photo itself is never uploaded.
