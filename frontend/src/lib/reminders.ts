/** Native build: no web push; the card explains. */
export const remindersSupported = false;
export const currentEndpoint = async (): Promise<string | null> => null;
export const subscribe = async (_publicKey: string): Promise<{ endpoint: string; keys: { p256dh: string; auth: string } }> => {
  throw new Error('Reminders work in the web app.');
};
export const unsubscribe = async (): Promise<void> => {};
export const timezone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata';
