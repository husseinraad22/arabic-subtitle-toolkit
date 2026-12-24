import { decodeSubtitle, repairMojibake } from './encoding.js';
import { convertSubtitle, formatSubtitle, parseSubtitle, removeStyling } from './formats.js';
import { convertPunctuationOrder, detectPunctuationOrder, embedRtl, useArabicPunctuation } from './rtl.js';
import { retime, sortCues } from './timing.js';

export * from './encoding.js';
export * from './formats.js';
export * from './rtl.js';
export * from './timing.js';

/** Repair a subtitle file. Options and report are described in index.d.ts. */
export function fixSubtitle(bytes, options = {}) {
  const { order = 'logical', fromOrder } = options;
  if (!['logical', 'legacy', 'keep'].includes(order)) throw new Error(`Unknown punctuation order: ${order}`);
  if (order === 'legacy' && options.embedRtl) throw new Error('Right-to-left marks need the logical order.');

  const decoded = decodeSubtitle(bytes, options.encoding);
  const repaired = repairMojibake(decoded.text);
  const input = parseSubtitle(repaired);
  let doc = convertSubtitle(input, options.to ?? input.format);
  if (options.plain) doc = removeStyling(doc);

  const detected = detectPunctuationOrder(doc.cues.map((cue) => cue.text));
  // In the standard order a leading full stop is wrong in any file, so clear cases are fixed even in a mixed one.
  const from = fromOrder ?? (detected.order === 'unclear' && order === 'logical' ? 'logical' : detected.order);
  const retimed = retime(doc.cues, options);
  const sorted = sortCues(retimed);
  let movedPunctuation = 0;
  const cues = sorted.map((cue) => {
    let { text } = cue;
    if (order !== 'keep' && from !== 'unclear') text = convertPunctuationOrder(text, { from, to: order });
    if (text !== cue.text) movedPunctuation++;
    if (options.arabicPunctuation) text = useArabicPunctuation(text);
    if (options.embedRtl) text = embedRtl(text);
    return { ...cue, text };
  });

  return {
    text: formatSubtitle({ ...doc, cues }),
    report: {
      encoding: decoded.encoding,
      encodingGuessed: decoded.guessed,
      repairedMojibake: repaired !== decoded.text,
      from: input.format,
      to: doc.format,
      cues: cues.length,
      droppedCues: input.cues.length - cues.length,
      reordered: sorted.some((cue, i) => cue !== retimed[i]),
      punctuation: detected,
      movedPunctuation,
    },
  };
}
