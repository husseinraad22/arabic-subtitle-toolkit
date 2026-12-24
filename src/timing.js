/** Put cues in time order, which some players need. Cues that start together keep their order. */
export const sortCues = (cues) => [...cues].sort((a, b) => a.start - b.start);

/**
 * Retime cues: first scale from one frame rate to another, then shift by
 * milliseconds. Cues that would end before zero are dropped.
 */
export function retime(cues, { shift = 0, fromFps, toFps } = {}) {
  if (!Number.isFinite(shift)) throw new Error('shift must be a number of milliseconds.');
  if ((fromFps === undefined) !== (toFps === undefined)) throw new Error('Give both frame rates, or neither.');
  if (fromFps !== undefined && !(fromFps > 0 && toFps > 0 && Number.isFinite(fromFps / toFps))) {
    throw new Error('Frame rates must be greater than zero.');
  }
  const ratio = fromFps === undefined ? 1 : fromFps / toFps;
  const move = (time) => Math.round(time * ratio + shift);
  return cues
    .map((cue) => ({ ...cue, start: Math.max(0, move(cue.start)), end: move(cue.end) }))
    .filter((cue) => cue.end > 0);
}
