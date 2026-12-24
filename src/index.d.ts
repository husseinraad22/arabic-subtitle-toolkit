export type SubtitleFormat = 'srt' | 'vtt';
export type PunctuationOrder = 'logical' | 'legacy';

export interface Cue {
  id: string;
  /** Milliseconds. */
  start: number;
  /** Milliseconds. */
  end: number;
  /** WebVTT cue settings, such as "line:0". */
  settings: string;
  text: string;
  /** WebVTT blocks (NOTE, STYLE, REGION) that come before this cue. */
  before: string[];
}

export interface SubtitleDocument {
  format: SubtitleFormat;
  header: string;
  cues: Cue[];
  trailing: string[];
}

export interface DecodedSubtitle {
  text: string;
  encoding: string;
  /** True when the bytes do not prove the encoding. */
  guessed: boolean;
}

export interface PunctuationReport {
  order: PunctuationOrder | 'unclear';
  /** Share of telling lines that agree with the majority, from 0 to 1. */
  confidence: number;
  logical: number;
  legacy: number;
}

export interface RetimeOptions {
  /** Milliseconds to add to every cue. */
  shift?: number;
  fromFps?: number;
  toFps?: number;
}

export interface FixOptions extends RetimeOptions {
  /** Source encoding; detected when omitted. */
  encoding?: string;
  /** Output format; same as the input when omitted. */
  to?: SubtitleFormat;
  /** Punctuation order to write. Default: 'logical'. */
  order?: PunctuationOrder | 'keep';
  /** Order the file uses now; detected when omitted. */
  fromOrder?: PunctuationOrder;
  /** Remove tags and ASS codes. */
  plain?: boolean;
  /** Change ? , ; to their Arabic forms after Arabic letters. */
  arabicPunctuation?: boolean;
  /** Add invisible right-to-left marks. */
  embedRtl?: boolean;
}

export interface FixReport {
  encoding: string;
  encodingGuessed: boolean;
  repairedMojibake: boolean;
  from: SubtitleFormat;
  to: SubtitleFormat;
  cues: number;
  droppedCues: number;
  reordered: boolean;
  punctuation: PunctuationReport;
  movedPunctuation: number;
}

export function fixSubtitle(bytes: Uint8Array, options?: FixOptions): { text: string; report: FixReport };

export function decodeSubtitle(bytes: Uint8Array, encoding?: string): DecodedSubtitle;
export function repairMojibake(text: string): string;

export function parseSubtitle(input: string): SubtitleDocument;
export function convertSubtitle(doc: SubtitleDocument, format: SubtitleFormat): SubtitleDocument;
export function formatSubtitle(doc: SubtitleDocument): string;
export function plainText(text: string): string;
export function removeStyling(doc: SubtitleDocument): SubtitleDocument;

export function detectPunctuationOrder(texts: string[]): PunctuationReport;
export function convertPunctuationOrder(
  text: string,
  orders: { from: PunctuationOrder; to: PunctuationOrder },
): string;
export function stripDirectionMarks(text: string): string;
export function useArabicPunctuation(text: string): string;
export function embedRtl(text: string): string;

export function sortCues<T extends { start: number }>(cues: T[]): T[];
export function retime<T extends { start: number; end: number }>(cues: T[], options?: RetimeOptions): T[];
