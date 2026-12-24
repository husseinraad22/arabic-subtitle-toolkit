// Reading and writing SRT and WebVTT.
//
// A document is { format, header, cues, trailing }.
// A cue is { id, start, end, settings, text, before } with times in milliseconds.
// `header`, `before` and `trailing` hold WebVTT-only blocks (STYLE, REGION, NOTE).

const TIME = String.raw`(?:(\d{1,6}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})`;
const TIMING_LINE = new RegExp(String.raw`^\s*${TIME}\s*-->\s*${TIME}(.*)$`);

const toAsciiDigits = (text) =>
  text
    .replace(/[\u0660-\u0669]/g, (d) => d.charCodeAt(0) - 0x0660)
    .replace(/[\u06F0-\u06F9]/g, (d) => d.charCodeAt(0) - 0x06f0);

const toMs = (h, m, s, fraction) =>
  Number(h ?? 0) * 3600000 + Number(m) * 60000 + Number(s) * 1000 + Number(fraction.padEnd(3, '0'));

function parseTiming(line) {
  // Direction marks and Arabic digits both turn up in timing lines of damaged files.
  const match = TIMING_LINE.exec(toAsciiDigits(line).replace(/[\u200E\u200F\u202A-\u202E]/g, ''));
  if (!match) return null;
  return {
    start: toMs(match[1], match[2], match[3], match[4]),
    end: toMs(match[5], match[6], match[7], match[8]),
    settings: match[9].trim(),
  };
}

function trimBlankLines(lines) {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start].trim()) start++;
  while (end > start && !lines[end - 1].trim()) end--;
  return lines.slice(start, end);
}

function parseSrt(lines) {
  // Split on timing lines, not blank lines: blank lines inside a cue are common.
  const timings = [];
  lines.forEach((line, i) => {
    const timing = parseTiming(line);
    if (!timing) return;
    const hasIndex = i > 0 && /^\s*\d+\s*$/.test(toAsciiDigits(lines[i - 1]));
    timings.push({ ...timing, line: i, from: hasIndex ? i - 1 : i });
  });
  return timings.map(({ start, end, line }, i) => ({
    id: String(i + 1),
    start,
    end,
    settings: '',
    text: trimBlankLines(lines.slice(line + 1, timings[i + 1]?.from ?? lines.length)).join('\n'),
    before: [],
  }));
}

/** Group VTT lines into blocks. Blank lines separate them, and so does a second timing line. */
function splitVttBlocks(lines) {
  const blocks = [];
  let block = [];
  let closed = true; // the header, or a cue that already has its timing
  const finish = () => {
    if (block.length) blocks.push(block);
    block = [];
    closed = false;
  };
  for (const line of lines) {
    if (!line.trim()) {
      finish();
      continue;
    }
    if (parseTiming(line) && !isVttComment(block)) {
      if (closed && block.length) {
        // Only a number is safely a cue id here; anything else is text or header.
        const id = block.length > 1 && /^\s*\d+\s*$/.test(block.at(-1)) ? [block.pop()] : [];
        finish();
        block = id;
      }
      closed = true;
    }
    block.push(line);
  }
  finish();
  return blocks;
}

const isVttComment = (block) => /^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(block[0] ?? '');

function parseVtt(lines) {
  const [header, ...blocks] = splitVttBlocks(lines);
  const cues = [];
  let pending = [];
  for (const block of blocks) {
    const at = parseTiming(block[0]) ? 0 : 1;
    const timing = isVttComment(block) || block[at] === undefined ? null : parseTiming(block[at]);
    if (!timing) {
      pending.push(block.join('\n'));
      continue;
    }
    cues.push({
      id: at === 1 ? block[0].trim() : '',
      ...timing,
      text: block.slice(at + 1).join('\n'),
      before: pending,
    });
    pending = [];
  }
  return { header: header.join('\n'), cues, trailing: pending };
}

/** Parse SRT or WebVTT text. Throws if there are no cues in it. */
export function parseSubtitle(input) {
  const text = input.replace(/^[\uFEFF\s]+/, '').replace(/\r\n?|[\u2028\u2029]/g, '\n');
  const lines = text.split('\n');
  const isVtt = /^WEBVTT(?:\s|$)/.test(text);
  const parsed = isVtt ? parseVtt(lines) : { header: '', cues: parseSrt(lines), trailing: [] };
  if (!parsed.cues.length) throw new Error('No subtitle cues found: this is not a readable SRT or VTT file.');
  return { format: isVtt ? 'vtt' : 'srt', ...parsed };
}

function formatTime(ms, separator) {
  const pad = (value, size = 2) => String(value).padStart(size, '0');
  const total = Math.max(0, Math.round(ms));
  return (
    `${pad(Math.floor(total / 3600000))}:${pad(Math.floor(total / 60000) % 60)}:` +
    `${pad(Math.floor(total / 1000) % 60)}${separator}${pad(total % 1000, 3)}`
  );
}

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0', lrm: '\u200E', rlm: '\u200F',
};

function decodeEntities(text) {
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (whole, decimal, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? whole;
    const code = decimal ? Number(decimal) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

const escapeVtt = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Text as a viewer should read it: no tags, no ASS codes, entities decoded. */
export const plainText = (text) =>
  decodeEntities(text.replace(/\{\\[^}]*\}/g, '').replace(/<\/?[a-z][^>]*>|<\d[\d:.]*>/gi, ''));

/** Remove all styling from a document, for players that show tags as text. */
export const removeStyling = (doc) => ({
  ...doc,
  cues: doc.cues.map((cue) => ({
    ...cue,
    text: doc.format === 'vtt' ? escapeVtt(plainText(cue.text)) : plainText(cue.text),
  })),
});

function srtTextToVtt(text) {
  return text
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<\/?font\b[^>]*>/gi, '')
    .split(/(<\/?[biu]>)/i)
    .map((part, i) =>
      i % 2
        ? part.toLowerCase()
        : escapeVtt(decodeEntities(part)),
    )
    .join('');
}

function vttTextToSrt(text) {
  return decodeEntities(
    text.replace(/<(\/?)([biu])(?:[.\s][^>]*)?>/g, '<$1$2>').replace(/<(?!\/?[biu]>)[^>]*>/g, ''),
  );
}

/** Convert a document to 'srt' or 'vtt'. Styling the target cannot hold is removed. */
export function convertSubtitle(doc, format) {
  if (format !== 'srt' && format !== 'vtt') throw new Error(`Unknown format: ${format}`);
  if (doc.format === format) return doc;
  const cues = doc.cues.map((cue) => ({
    ...cue,
    // {\an7}, {\an8} and {\an9} are the usual SRT way to ask for the top of the screen.
    settings: format === 'vtt' && /\{\\an[789]\}/.test(cue.text) ? 'line:0' : '',
    text: format === 'vtt' ? srtTextToVtt(cue.text) : vttTextToSrt(cue.text),
    before: [],
  }));
  return { format, header: format === 'vtt' ? 'WEBVTT' : '', cues, trailing: [] };
}

/** Write a document in its own format. SRT cues are renumbered from 1. */
export function formatSubtitle(doc) {
  // A blank line would end the cue early for most players.
  const body = (cue) => cue.text.replace(/\n(?:[^\S\n]*\n)+/g, '\n');
  if (doc.format === 'srt') {
    return doc.cues
      .map((cue, i) => `${i + 1}\n${formatTime(cue.start, ',')} --> ${formatTime(cue.end, ',')}\n${body(cue)}\n`)
      .join('\n');
  }
  const blocks = [doc.header];
  for (const cue of doc.cues) {
    const timing = `${formatTime(cue.start, '.')} --> ${formatTime(cue.end, '.')} ${cue.settings}`.trim();
    blocks.push(...cue.before, [cue.id, timing, body(cue)].filter(Boolean).join('\n'));
  }
  return [...blocks, ...doc.trailing].join('\n\n') + '\n';
}
