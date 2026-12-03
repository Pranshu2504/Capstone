/** Native build: no microphone support yet, so the assistant takes typed commands. */
export interface Mic {
  stop(): void;
  pause(paused: boolean): void;
}

export const micSupported = false;

export async function openMic(_handlers: { onPhrase: (wav: Blob) => void; onStart?: () => void }): Promise<Mic> {
  throw new Error('Voice works in the web app for now.');
}

export async function playSpeech(_base64: string | null, _fallbackText: string, _language?: string): Promise<void> {}
export function stopSpeech(): void {}
