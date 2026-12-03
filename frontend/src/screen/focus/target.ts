/**
 * Which face in view is the profile owner, and which slice of the picture is
 * theirs. Pure functions, no camera or model code, so the rules can be tested.
 *
 * Distances are face-descriptor distances to the owner's profile photo
 * (0 = identical). Below MATCH it is the same person.
 */
export const MATCH = 0.5;
/** A locked owner may drift this far (turned head, bad light) before it counts against them. */
const KEEP = 0.56;
/** ...but only this long without a clear match. */
const PROOF_MS = 3000;
/** Two faces this close in score can't be told apart: lock neither. */
const MARGIN = 0.05;
/** Frames in a row needed to lock on, or to move the lock to a different face. */
const CONFIRM = 2;
/** How long the owner may go unseen before the lock is dropped. */
const OWNER_HOLD_MS = 1500;
/** Bystanders are remembered longer: forgetting one would let them be dressed. */
const OTHER_HOLD_MS = 3000;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Detection {
  box: Box;
  distance: number;
}

export interface Person {
  box: Box;
  seenAt: number;
}

export interface Owner extends Person {
  /** Last time the face clearly matched, not just roughly. */
  provenAt: number;
}

export interface Tracking {
  owner: Owner | null;
  others: Person[];
  /** A face building up the frames needed to become the owner. */
  candidate: { box: Box; frames: number } | null;
}

export const EMPTY: Tracking = { owner: null, others: [], candidate: null };

const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/** The same face one frame later: close by and a similar size. */
function samePlace(a: Box, b: Box): boolean {
  const p = centre(a);
  const q = centre(b);
  const ratio = a.w / b.w;
  return Math.hypot(p.x - q.x, p.y - q.y) < Math.max(a.w, b.w) * 1.2 && ratio > 0.55 && ratio < 1.8;
}

export function track(prev: Tracking, found: Detection[], now: number): Tracking {
  const ranked = [...found].sort((a, b) => a.distance - b.distance);
  const best = ranked[0];
  const clear = best && best.distance < MATCH && (!ranked[1] || ranked[1].distance - best.distance >= MARGIN);

  // The face where the owner just was, provided it still looks like them.
  const last = prev.owner;
  let kept = last
    ? ranked.find((d) => samePlace(last.box, d.box) && (d.distance < MATCH || (d.distance < KEEP && now - last.provenAt < PROOF_MS)))
    : undefined;
  // A clearly better match elsewhere (two people crossed over) outranks position.
  const challenger = clear && best !== kept && (!kept || kept.distance - best.distance >= 0.08) ? best : undefined;

  let candidate: Tracking['candidate'] = null;
  let owner: Detection | undefined = kept;
  if (challenger) {
    const frames = prev.candidate && samePlace(prev.candidate.box, challenger.box) ? prev.candidate.frames + 1 : 1;
    if (frames >= CONFIRM) {
      owner = challenger;
      kept = undefined;
    } else {
      candidate = { box: challenger.box, frames };
      // While in doubt, dress nobody rather than possibly the wrong person.
      owner = undefined;
    }
  }

  const ownerPerson: Owner | null = owner
    ? { box: owner.box, seenAt: now, provenAt: owner.distance < MATCH ? now : (last?.provenAt ?? now) }
    : !challenger && prev.owner && now - prev.owner.seenAt < OWNER_HOLD_MS && !found.some((d) => samePlace(prev.owner!.box, d.box))
      ? prev.owner
      : null;

  const seen: Person[] = found.filter((d) => d !== owner).map((d) => ({ box: d.box, seenAt: now }));
  const remembered = prev.others.filter(
    (o) => now - o.seenAt < OTHER_HOLD_MS && !found.some((d) => samePlace(o.box, d.box)),
  );
  return { owner: ownerPerson, others: [...seen, ...remembered], candidate };
}

export interface Region {
  /** The owner's slice of the frame, full height. */
  rect: Box;
  /** Areas inside it that belong to someone standing behind. */
  holes: Box[];
}

export type Focus = { status: 'locked'; region: Region } | { status: 'searching' } | { status: 'blocked' };

/** Half-width of a person's slice, in face widths: shoulders and relaxed arms. */
const REACH = 2.6;

export function focusOn(t: Tracking, width: number, height: number): Focus {
  if (!t.owner) return { status: 'searching' };
  // Alone in view: the whole picture, exactly as without face targeting.
  if (!t.others.length) return { status: 'locked', region: { rect: { x: 0, y: 0, w: width, h: height }, holes: [] } };

  const me = t.owner.box;
  const mx = centre(me).x;
  let left = mx - me.w * REACH;
  let right = mx + me.w * REACH;
  const holes: Box[] = [];

  for (const { box } of t.others) {
    const ox = centre(box).x;
    const overlapping = Math.abs(ox - mx) < (me.w + box.w) * 0.6;
    if (overlapping) {
      // Someone nearer the camera (bigger face) is in front of the owner.
      if (box.w > me.w * 1.15) return { status: 'blocked' };
      // Someone behind: blank their head and the body under it.
      holes.push({ x: box.x - box.w * 0.25, y: box.y - box.h * 0.35, w: box.w * 1.5, h: box.h * 1.6 });
      continue;
    }
    // Side by side: the border sits between them, further from the bigger (nearer) person.
    const border = mx + (ox - mx) * (me.w / (me.w + box.w));
    if (ox < mx) left = Math.max(left, border);
    else right = Math.min(right, border);
  }

  left = Math.max(0, left);
  right = Math.min(width, right);
  // A sliver too narrow to hold a body would dress nothing sensible.
  if (right - left < me.w * 1.4) return { status: 'blocked' };
  return { status: 'locked', region: { rect: { x: left, y: 0, w: right - left, h: height }, holes } };
}
