/** The browser's share sheet where there is one, otherwise the clipboard. */
export async function shareLink(url: string, message: string): Promise<string> {
  if (navigator.share) {
    try {
      await navigator.share({ title: 'ZORA', text: message, url });
      return 'Shared.';
    } catch (err) {
      if ((err as { name?: string }).name === 'AbortError') return '';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'Link copied. Paste it to a friend.';
  } catch {
    return `Copy this link: ${url}`;
  }
}
