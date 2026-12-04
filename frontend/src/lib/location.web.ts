/** Where this device is, from the browser (which asks the person first). Android: location.ts. */
export interface Coords {
  lat: number;
  lon: number;
}

/** Two decimals is about a kilometre: plenty for a town and its weather. */
const round = (n: number) => Math.round(n * 100) / 100;

/** The device's position, or null if it is unavailable or not allowed. */
export function deviceCoords(): Promise<Coords | null> {
  if (!navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: round(p.coords.latitude), lon: round(p.coords.longitude) }),
      () => resolve(null),
      { timeout: 15_000, maximumAge: 10 * 60_000 },
    );
  });
}
