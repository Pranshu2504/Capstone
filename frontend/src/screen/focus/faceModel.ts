/**
 * The face models and how a profile photo is read. Shared by the mirror, which
 * looks for that face, and the app, which checks the photo before saving it.
 */
import type * as FaceApi from '@vladmandic/face-api';

const MODELS = '/face-models';

let library: Promise<typeof FaceApi> | null = null;

/**
 * Picks the maths engine and waits for it before any model is touched. Left to
 * itself the library also tries `wasm`, which starts slowly (we don't ship its
 * files) and fails every load that arrives before it has given up.
 */
async function startEngine(faceapi: typeof FaceApi): Promise<void> {
  const tf = faceapi.tf as unknown as { setBackend(name: string): Promise<boolean>; ready(): Promise<void> };
  for (const engine of ['webgl', 'cpu']) {
    // webgl is the fast one; cpu works on devices or browsers that refuse it.
    if (await tf.setBackend(engine).catch(() => false)) return tf.ready();
  }
  throw new Error('this browser cannot run it');
}

export function loadLibrary(): Promise<typeof FaceApi> {
  library ??= (async () => {
    const faceapi = await import('@vladmandic/face-api');
    await startEngine(faceapi);
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODELS),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODELS),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODELS),
    ]);
    return faceapi;
  })().catch((err) => {
    library = null;
    throw new Error(`Face recognition could not load (${err instanceof Error ? err.message : err}).`);
  });
  return library;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("The profile face photo couldn't be loaded."));
    img.src = src;
  });
}

/** The photo has no face, or more than one: the person has to choose another. */
export class FacePhotoProblem extends Error {}

/** The one face in a profile photo, as the numbers faces are compared by. */
export async function readProfileFace(url: string): Promise<Float32Array> {
  const faceapi = await loadLibrary();
  const photo = await loadImage(url);
  const detect = (inputSize: number) =>
    faceapi
      .detectAllFaces(photo, new faceapi.TinyFaceDetectorOptions({ inputSize, scoreThreshold: 0.4 }))
      .withFaceLandmarks()
      .withFaceDescriptors();
  // A close-up selfie and a half-length photo need different detector sizes.
  let faces: Awaited<ReturnType<typeof detect>> = [];
  for (const size of [512, 320, 224, 608]) {
    faces = await detect(size);
    if (faces.length) break;
  }
  // Tiny faces far behind don't make the photo ambiguous.
  const largest = Math.max(0, ...faces.map((f) => f.detection.box.width));
  faces = faces.filter((f) => f.detection.box.width > largest / 2);
  if (faces.length !== 1) {
    throw new FacePhotoProblem(
      faces.length
        ? 'Your profile photo has more than one face. Add a photo of only you in the app.'
        : 'No face found in your profile photo. Add a clear, front-facing one in the app.',
    );
  }
  return faces[0].descriptor;
}
