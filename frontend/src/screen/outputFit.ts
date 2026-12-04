/**
 * Lines the dressed picture up with the plain camera picture, so switching
 * between them shows the same person in the same place: no zoom, no shift.
 *
 * iKawn delivers a fixed 1280×720 frame and keeps the camera's aspect ratio
 * by padding (a 640×480 camera comes back as a 960×720 picture between black
 * bars). Drawn with object-fit: cover like the camera, that picture would be
 * a different size from the camera's, and on a wide screen the bars show.
 * Instead the output is sized so its picture area covers exactly what the
 * camera covers, and the bars fall outside the screen.
 */
import { useEffect, useState, type CSSProperties } from 'react';

interface Size {
  w: number;
  h: number;
}

/** Exported for tests. Where to draw the output so its padded picture matches the camera drawn with cover. */
export function fitOutput(screen: Size, camera: Size, output: Size): { left: number; top: number; width: number; height: number } {
  // The picture inside the padded output frame: the camera's aspect, contained.
  const contain = Math.min(output.w / camera.w, output.h / camera.h);
  const pictureH = camera.h * contain;
  // How big the camera is drawn (cover), and so how big the output's picture must be.
  const cover = Math.max(screen.w / camera.w, screen.h / camera.h);
  const scale = (camera.h * cover) / pictureH;
  const width = output.w * scale;
  const height = output.h * scale;
  return { left: (screen.w - width) / 2, top: (screen.h - height) / 2, width, height };
}

const sizeOf = (v: HTMLVideoElement | null): Size | null =>
  v && v.videoWidth && v.videoHeight ? { w: v.videoWidth, h: v.videoHeight } : null;

/**
 * Inline style for the output <video>, or undefined to leave it as cover
 * (no camera size yet, or a provider whose output already matches).
 */
export function useOutputFit(
  cam: HTMLVideoElement | null,
  out: HTMLVideoElement | null,
  stream: MediaStream | null,
  enabled: boolean,
): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);

  useEffect(() => {
    if (!enabled || !cam || !out || !stream) {
      setStyle(undefined);
      return;
    }
    const update = () => {
      const c = sizeOf(cam);
      const o = sizeOf(out);
      if (!c || !o) return setStyle(undefined);
      const r = fitOutput({ w: window.innerWidth, h: window.innerHeight }, c, o);
      setStyle({
        inset: 'auto',
        left: `${r.left}px`,
        top: `${r.top}px`,
        width: `${r.width}px`,
        height: `${r.height}px`,
        objectFit: 'fill',
      });
    };
    update();
    // A video's 'resize' fires when its frame size changes (first frame, resolution switch).
    cam.addEventListener('resize', update);
    out.addEventListener('resize', update);
    out.addEventListener('loadedmetadata', update);
    window.addEventListener('resize', update);
    return () => {
      cam.removeEventListener('resize', update);
      out.removeEventListener('resize', update);
      out.removeEventListener('loadedmetadata', update);
      window.removeEventListener('resize', update);
    };
  }, [cam, out, stream, enabled]);

  return style;
}
