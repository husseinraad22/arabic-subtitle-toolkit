// Right-to-left fixes.
//
// Subtitle files store Arabic, Persian and Hebrew punctuation in two orders:
//   logical  "مرحبا!"  standard Unicode order, for players with right-to-left lines
//   legacy   "!مرحبا"  typed at the front, for old players with left-to-right lines
// One line is weak evidence, so the order is decided for a whole file.

const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]|&(?:lrm|rlm);/g;
// A tag, a WebVTT timestamp, an ASS code, a direction entity, or one character.
const TOKEN = /<\/?[a-zA-Z][^>]*>|<\d[\d:.]*>|\{\\[^}]*\}|&(?:lrm|rlm);|[\s\S]/gu;
const HIDDEN = /^(?:<.+>|\{\\.*\}|&(?:lrm|rlm);|[\r\u200E\u200F\u202A-\u202E\u2066-\u2069])$/su;
const DASH = /^[-\u2013\u2014]$/;
const SPACE = /^\s$/;
// The Arabic question mark and semicolon are strongly right-to-left, so at the end
// of a line they display correctly either way. Only at the front are they misplaced.
const END_PUNCTUATION = /^[.,:!?\u060C\u2026]$/;
const START_PUNCTUATION = /^[.,:!?\u060C\u2026\u061B\u061F]$/;

const mapLines = (text, change) => text.split('\n').map(change).join('\n');

/** Split a line into its movable edges. Null if its text does not start in an RTL script. */
function analyseLine(line) {
  const tokens = line.match(TOKEN) ?? [];
  const visible = tokens.flatMap((token, i) => (HIDDEN.test(token) ? [] : [i]));
  const at = (i) => tokens[visible[i]] ?? '';
  let start = 0;
  let end = visible.length - 1;
  const skipSpaces = () => {
    const before = start;
    while (start <= end && SPACE.test(at(start))) start++;
    return start > before;
  };
  const skipSpacesBack = () => {
    const before = end;
    while (end >= start && SPACE.test(at(end))) end--;
    return end < before;
  };

  skipSpaces();
  skipSpacesBack();
  const first = start;
  const last = end;
  const edge = { startDash: '', endDash: '', startMarks: '', endMarks: '' };
  if (DASH.test(at(start))) {
    edge.startDash = at(start++);
    if (skipSpaces()) edge.startDash += ' ';
  }
  while (start <= end && START_PUNCTUATION.test(at(start))) edge.startMarks += at(start++);
  if (edge.startMarks) skipSpaces();
  if (end > start && DASH.test(at(end))) {
    edge.endDash = at(end--);
    if (skipSpacesBack()) edge.endDash += ' ';
  }
  while (end > start && END_PUNCTUATION.test(at(end))) edge.endMarks = at(end--) + edge.endMarks;
  if (edge.endMarks) skipSpacesBack();
  if (start > end || !RTL_CHAR.test(at(start))) return null;

  const hiddenBetween = (from, to) => tokens.slice(from, to).filter((token) => HIDDEN.test(token)).join('');
  return {
    ...edge,
    open: tokens.slice(0, visible[first]).join('') + hiddenBetween(visible[first], visible[start]),
    core: tokens.slice(visible[start], visible[end] + 1).join(''),
    close: hiddenBetween(visible[end] + 1, visible[last] + 1) + tokens.slice(visible[last] + 1).join(''),
  };
}

// An ellipsis may belong at either end, so it says nothing about the order.
const isClear = (marks) => marks !== '' && !/^(?:\.{2,}|\u2026+)$/.test(marks);

function lineOrder(parts) {
  if (!parts) return null;
  if (isClear(parts.startMarks) && !parts.endMarks) return 'legacy';
  if (isClear(parts.endMarks) && !parts.startMarks) return 'logical';
  return null;
}

/**
 * Decide which punctuation order a file uses.
 *
 * @param {string[]} texts The text of every cue.
 * @returns {{ order: 'logical'|'legacy'|'unclear', confidence: number, logical: number, legacy: number }}
 *   `confidence` is the share of telling lines that agree with the majority.
 */
export function detectPunctuationOrder(texts) {
  const votes = { logical: 0, legacy: 0 };
  for (const line of texts.flatMap((text) => text.split('\n'))) {
    const order = lineOrder(analyseLine(line));
    if (order) votes[order]++;
  }
  const total = votes.logical + votes.legacy;
  const winner = votes.legacy > votes.logical ? 'legacy' : 'logical';
  const confidence = total ? votes[winner] / total : 0;
  return { order: total >= 2 && confidence >= 0.8 ? winner : 'unclear', confidence, ...votes };
}

const reverse = (text) => [...text].reverse().join('');

/**
 * Convert text between punctuation orders. `from` describes the whole file.
 * When `from` equals `to`, only lines that clearly disagree with it are changed.
 */
export function convertPunctuationOrder(text, { from, to }) {
  for (const order of [from, to]) {
    if (order !== 'logical' && order !== 'legacy') throw new Error(`Unknown punctuation order: ${order}`);
  }
  return mapLines(text, (line) => {
    const parts = analyseLine(line);
    if (!parts) return line;
    const own = lineOrder(parts);
    if (own === to || (from === to && !own)) return line;

    let { startDash, endDash } = parts;
    if (to === 'logical' && !startDash) [startDash, endDash] = [endDash, ''];
    else if (to === 'legacy' && !endDash) [startDash, endDash] = ['', startDash];
    const spacedEndDash = endDash.endsWith(' ') ? ` ${endDash.trim()}` : endDash;
    const result =
      parts.open + startDash + reverse(parts.endMarks) + parts.core + reverse(parts.startMarks) +
      spacedEndDash + parts.close;
    // Direction marks would undo the point of the legacy order.
    return to === 'legacy' ? stripDirectionMarks(result) : result;
  });
}

/** Remove invisible direction marks. */
export const stripDirectionMarks = (text) => text.replace(MARKS, '');

/** Use Arabic forms of ? , ; when they follow an Arabic letter. */
export const useArabicPunctuation = (text) =>
  text.replace(
    /([\u0621-\u0652])(\s*)([?,;])/g,
    (_, letter, space, mark) => letter + space + { '?': '\u061F', ',': '\u060C', ';': '\u061B' }[mark],
  );

/**
 * Mark every line that contains right-to-left text as a right-to-left line.
 * This also fixes the word order of lines that begin with an English word.
 * Not every player honours the marks, so test yours. Expects logical order.
 */
export const embedRtl = (text) =>
  mapLines(stripDirectionMarks(text), (line) => {
    const tokens = line.match(TOKEN) ?? [];
    const isVisible = (token) => !HIDDEN.test(token);
    if (!tokens.some((token) => isVisible(token) && RTL_CHAR.test(token))) return line;
    const first = tokens.findIndex(isVisible);
    const last = tokens.findLastIndex(isVisible);
    return [
      ...tokens.slice(0, first), '\u202B', ...tokens.slice(first, last + 1), '\u202C', ...tokens.slice(last + 1),
    ].join('');
  });
