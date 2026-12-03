import { Share } from 'react-native';

/** Offers a link to the phone's share sheet. Resolves to a line for the screen. */
export async function shareLink(url: string, message: string): Promise<string> {
  await Share.share({ message: `${message} ${url}` });
  return 'Shared.';
}
