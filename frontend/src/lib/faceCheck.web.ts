import { FacePhotoProblem, readProfileFace } from '@/screen/focus/faceModel';

/** Refuses a profile photo the mirror couldn't recognise anyone from, before it is saved. */
export async function checkFacePhoto(uri: string): Promise<void> {
  try {
    await readProfileFace(uri);
  } catch (err) {
    if (err instanceof FacePhotoProblem) throw new Error(err.message.replace(' in the app', ''));
    // The models didn't load here; the mirror checks the photo again before using it.
    console.warn('[face] could not check the photo', err);
  }
}
