// Decoding subtitle bytes, and repairing text that was already decoded wrongly.

// Bytes 0x80-0x9F of windows-1252. The rest of the upper half equals Latin-1.
// Written out because some Node versions decode windows-1252 as plain Latin-1.
const CP1252_80_9F =
  '\u20AC\u0081\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u008D\u017D\u008F' +
  '\u0090\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u009D\u017E\u0178';

const upperBytes = Uint8Array.from({ length: 128 }, (_, i) => i + 128);
const cp1252Upper = [...CP1252_80_9F, ...Array.from({ length: 96 }, (_, i) => String.fromCharCode(0xa0 + i))];
const cp1256Upper = [...new TextDecoder('windows-1256').decode(upperBytes)];

const toByteMap = (chars) => new Map(chars.map((char, i) => [char, i + 128]));
const CP1252_BYTES = toByteMap(cp1252Upper);
const CP1256_BYTES = toByteMap(cp1256Upper);

// Hebrew letters, then Arabic letters including the Persian, Urdu and Kurdish additions.
const RTL_LETTER = /[\u05D0-\u05EA\u0621-\u064A\u0671-\u06D3]/g;
const count = (text, regex) => (text.match(regex) ?? []).length;

/** Turn text back into single bytes, or null if a character does not fit. */
function toBytes(text, map) {
  const bytes = [];
  for (const char of text) {
    const code = char.codePointAt(0);
    const byte = code < 128 ? code : map.get(char);
    if (byte === undefined) return null;
    bytes.push(byte);
  }
  return Uint8Array.from(bytes);
}

function decodeStrictUtf8(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

const isAsciiLetter = (byte) => (byte >= 0x41 && byte <= 0x5a) || (byte >= 0x61 && byte <= 0x7a);

/** Guess a single-byte encoding from which letter bytes are used. */
function guessSingleByte(bytes) {
  let letters = 0;
  let besideAscii = 0;
  let lowRange = 0; // 0xC0-0xDF: over half the Arabic alphabet, only vowel points in Hebrew
  let isoOnly = 0; // 0xE7-0xEB: ه و ى ي in ISO-8859-6, French accents in windows-1256
  bytes.forEach((byte, i) => {
    if (byte < 0xc0) return;
    letters++;
    if (isAsciiLetter(bytes[i - 1]) || isAsciiLetter(bytes[i + 1])) besideAscii++;
    if (byte <= 0xdf) lowRange++;
    if (byte >= 0xe7 && byte <= 0xeb) isoOnly++;
  });
  if (!letters) return 'windows-1256';
  if (besideAscii / letters > 0.5) return 'windows-1252';
  if (lowRange / letters < 0.1) return 'windows-1255';
  if (isoOnly / letters > 0.05) return 'iso-8859-6';
  return 'windows-1256';
}

function decodeSingleByte(bytes, encoding) {
  if (encoding !== 'windows-1252') return new TextDecoder(encoding).decode(bytes);
  return Array.from(bytes, (byte) => (byte < 128 ? String.fromCharCode(byte) : cp1252Upper[byte - 128])).join('');
}

/** UTF-16 without a byte order mark: digits and line breaks leave zeros on one side. */
function guessUtf16(bytes) {
  const zeros = [0, 0];
  bytes.forEach((byte, i) => {
    if (byte === 0) zeros[i % 2]++;
  });
  const total = zeros[0] + zeros[1];
  if (total < bytes.length * 0.1) return null;
  if (zeros[1] >= total * 0.9) return 'utf-16le';
  return zeros[0] >= total * 0.9 ? 'utf-16be' : null;
}

/** UTF-8 that was read as windows-1252 ("Ø§Ù„") or windows-1256 ("ط§ظ„"). */
function repairUtf8Line(line) {
  for (const map of [CP1252_BYTES, CP1256_BYTES]) {
    const bytes = toBytes(line, map);
    const decoded = bytes && decodeStrictUtf8(bytes);
    // Two letters at least: one valid pair can occur by chance in good text.
    if (decoded && decoded !== line && count(decoded, RTL_LETTER) >= 2) return decoded;
  }
  return line;
}

/** A right-to-left single-byte encoding that was read as windows-1252 ("ÇáÓáÇã"). */
function looksReadAs1252(text) {
  if (count(text, RTL_LETTER) > 0) return false;
  const words = text.match(/[A-Za-z\u00C0-\u00FF]+/g) ?? [];
  // European words mix accents with plain letters; these words have no plain letters.
  const accentedOnly = words.filter((word) => word.length > 1 && !/[A-Za-z]/.test(word));
  return accentedOnly.length > 0 && accentedOnly.length >= words.length / 2;
}

/** Repair text that was decoded with the wrong encoding. Good text is returned unchanged. */
export function repairMojibake(text) {
  const repaired = text.split('\n').map(repairUtf8Line).join('\n');
  if (!looksReadAs1252(repaired)) return repaired;
  const lines = repaired.split('\n').map((line) => ({ line, bytes: toBytes(line, CP1252_BYTES) }));
  const encoding = guessSingleByte(Uint8Array.from(lines.flatMap(({ bytes }) => [...(bytes ?? []), 10])));
  return lines.map(({ line, bytes }) => (bytes ? decodeSingleByte(bytes, encoding) : line)).join('\n');
}

/**
 * Decode subtitle bytes. Without an explicit encoding: byte order mark, UTF-16
 * pattern, strict UTF-8, then a guess between windows-1256, ISO-8859-6,
 * windows-1255 and windows-1252. `guessed` is true when the bytes do not prove it.
 */
export function decodeSubtitle(bytes, encoding) {
  const result = (name, guessed, text = new TextDecoder(name).decode(bytes)) => ({ text, encoding: name, guessed });
  if (encoding) return result(encoding, false);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return result('utf-16le', false);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return result('utf-16be', false);
  const utf16 = guessUtf16(bytes);
  if (utf16) return result(utf16, true);
  const utf8 = decodeStrictUtf8(bytes);
  if (utf8 !== null) return result('utf-8', false, utf8);
  const guess = guessSingleByte(bytes);
  return result(guess, true, decodeSingleByte(bytes, guess));
}
