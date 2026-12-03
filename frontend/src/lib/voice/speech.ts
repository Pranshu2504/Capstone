/** Native build: no browser speech engine. */
import type { Recognizer } from './session';

export const freeSpeechSupported = false;
export const createRecognizer = (): Recognizer => {
  throw new Error('Voice works in the web app.');
};
export async function say(_text: string, _language?: string): Promise<void> {}
export function hush(): void {}
export function chime(): void {}
export function keepAwake(_on: boolean): void {}
