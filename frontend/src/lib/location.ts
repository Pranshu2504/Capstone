/**
 * The Android build has no location module yet, so the place and weather there
 * come from the network address. The web build uses location.web.ts.
 */
export interface Coords {
  lat: number;
  lon: number;
}

export async function deviceCoords(): Promise<Coords | null> {
  return null;
}
