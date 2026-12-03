/**
 * Cleans up what speech recognition heard before the rules read it: number
 * words into digits, and everyday Hinglish into the English the rules know.
 */
const DIGITS: Record<string, string> = { zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' };

/** "four eight two, nine one three" or "double four" → digits, only in runs of three or more. */
export function spokenDigits(text: string): string {
  const word = `(?:(?:double|triple)\\s+)?(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|\\d)`;
  return text.replace(new RegExp(`\\b${word}(?:[\\s,-]+${word}){2,}\\b`, 'gi'), (run) => {
    let out = '';
    let times = 1;
    for (const token of run.toLowerCase().split(/[\s,-]+/)) {
      if (token === 'double') times = 2;
      else if (token === 'triple') times = 3;
      else {
        out += (DIGITS[token] ?? token).repeat(times);
        times = 1;
      }
    }
    return out;
  });
}

const HINGLISH: [RegExp, string][] = [
  [/\bkya (?:pehnu|pehnun|pahnu|pahenu|pehno|pehen(?:oon|u)?)\b/g, 'what should i wear'],
  [/\b(?:pehen ?ke|pahan ?ke) dikha(?:o| do)?\b|\btry kar(?:o| do)?\b/g, 'try on'],
  [/\b(?:dikhao|dikha do|dikhaiye)\b/g, 'show'],
  [/\b(?:kholo|khol do)\b/g, 'open'],
  [/\b(?:band karo|band kar do)\b/g, 'turn off'],
  [/\b(?:chalu karo|on karo|chala do)\b/g, 'turn on'],
  [/\b(?:connect|jod) kar(?:o| do)\b|\bjodo\b/g, 'connect'],
  [/\b(?:suggest|recommend) kar(?:o| do)\b|\bbatao kya\b/g, 'suggest'],
  [/\b(?:mera|meri|mere)\b/g, 'my'],
  [/\b(?:almari|kapde|kapda)\b/g, 'closet'],
  [/\b(?:neela|neeli)\b/g, 'blue'], [/\b(?:kala|kali)\b/g, 'black'], [/\b(?:safed)\b/g, 'white'], [/\b(?:lal|laal)\b/g, 'red'], [/\b(?:hara|hari)\b/g, 'green'],
];
const VERBS = '(show|open|connect|try on|suggest|turn off|turn on)';

export function normalise(text: string): string {
  let t = text.toLowerCase();
  let hindi = false;
  for (const [re, to] of HINGLISH) {
    const next = t.replace(re, to);
    if (next !== t) hindi = true;
    t = next;
  }
  // Hindi puts the verb last: "my closet show" → "show my closet".
  if (hindi) {
    const m = new RegExp(`^(.+?)\\s+${VERBS}$`).exec(t.replace(/[.!?]+$/, '').trim());
    if (m) t = `${m[2]} ${m[1]}`;
  }
  return spokenDigits(t).replace(/\s+/g, ' ').trim();
}
