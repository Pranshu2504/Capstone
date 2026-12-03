/** Something shared to ZORA from another app. */
export interface Shared {
  /** Share text or link, as the sending app wrote it. */
  link: string;
  /** How many photos are waiting to be read with readSharedPhotos(). */
  photos: number;
}

// The native build has no web share target.
export const getShared = (): Shared | null => null;
export const clearShared = (): void => {};
export const readSharedPhotos = async (): Promise<{ uri: string; name: string; type: string }[]> => [];
