/**
 * "Hey ZORA" detection on a transcript. Speech to text spells the name several
 * ways, so near-misses count when they follow a greeting. "Zara" is also a
 * shop, so on its own it never wakes the app.
 */
const GREETED = /^\W*(?:(?:hey|hi|hello|ok|okay|a|hay)[\s,!.-]+)(?:zora|zorah|zohra|zoraa|zara|zorro|sora|jora|zoya|zola|zaura|jorah|sorah|z ora|ज़ोरा|जोरा)\b[\s,!.?-]*/i;
const NAMED = /^\W*(?:zora|zorah|zohra|ज़ोरा|जोरा)\b[\s,!.?-]*/i;

export function parseWake(transcript: string): { woke: boolean; rest: string } {
  const t = transcript.trim();
  const m = GREETED.exec(t) ?? NAMED.exec(t);
  return m ? { woke: true, rest: t.slice(m[0].length).trim() } : { woke: false, rest: t };
}

export const isYes = (t: string) => /^\W*(yes|yeah|yep|yes please|confirm|do it|go ahead|sure)\W*$/i.test(t);
export const isNo = (t: string) => /^\W*(no|nope|no thanks|cancel|don't|do not|stop)\W*$/i.test(t);
