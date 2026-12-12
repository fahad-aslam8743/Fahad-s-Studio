// Intelligent Speech Chunker for Conversational Speech
// Combines short adjacent sentences into natural-sized chunks (typically 100-320 characters)
// so TTS never inserts awkward artificial dead pauses on every full stop, while still starting
// speech quickly on longer responses. Protects abbreviations and decimals from false splits.

export interface SpeechChunkerOptions {
  firstMinWords?: number;
  firstMinChars?: number;
  minWords?: number;
  minChars?: number;
  maxChars?: number;
}

const ABBREVIATION_END_RE = /(?:^|[\s(])(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|eg|ie|e\.g|i\.e|u\.s|u\.k|a\.m|p\.m|no|vol|fig|approx|inc|ltd|corp|co)\.\s*$/i;
const DECIMAL_OR_HOST_RE = /\d\.\s*$/;
const URL_DOMAIN_TOKEN_RE = /(?:https?:\/\/\S+|www\.\S+|\b[a-z0-9-]+\.(?:com|org|net|io|ai|dev|edu|gov|co|pk|uk|app)(?:\/\S*)?)$/i;

function isProtectedPeriod(prefix: string, remainder: string): boolean {
  // Decimal like "3.14" or domain like "youtube.com" where punctuation isn't followed by whitespace
  if (DECIMAL_OR_HOST_RE.test(prefix) && /^\d/.test(remainder)) return true;
  if (URL_DOMAIN_TOKEN_RE.test(prefix.replace(/\.$/, '')) && !/^\s/.test(remainder)) return true;
  if (/[a-z0-9]\.$/i.test(prefix) && /^[a-z]{2,}\b/i.test(remainder)) return true;
  if (ABBREVIATION_END_RE.test(prefix)) return true;
  return false;
}

function findNaturalSentenceSplit(buffer: string): {chunk: string; rest: string} | null {
  const re = /([.!?。！？۔؟\n]+)(?:\s+|$)/gu;
  let match: RegExpExecArray | null;
  while ((match = re.exec(buffer)) !== null) {
    const endIdx = match.index + match[1].length;
    const candidate = buffer.slice(0, endIdx).trim();
    const rest = buffer.slice(match.index + match[0].length);

    if (!candidate) continue;
    // Skip periods in abbreviations ("Dr. Smith"), decimals ("3.14"), or URLs ("https://youtube.com")
    if (match[1] === '.' && isProtectedPeriod(buffer.slice(0, endIdx), rest)) {
      continue;
    }

    return {chunk: candidate, rest};
  }
  return null;
}

export class SpeechChunker {
  private buffer = '';
  private firstMinWords: number;
  private firstMinChars: number;
  private minWords: number;
  private minChars: number;
  private maxChars: number;
  private emittedCount = 0;
  private lastEmittedNorm = '';

  constructor(options: SpeechChunkerOptions = {}) {
    this.minWords = options.minWords ?? 12;
    this.minChars = options.minChars ?? 95;
    this.firstMinWords = options.firstMinWords ?? this.minWords;
    this.firstMinChars = options.firstMinChars ?? this.minChars;
    this.maxChars = options.maxChars ?? 320;
  }

  private acceptChunk(candidate: string): string | null {
    const clean = candidate.trim();
    if (!clean) return null;
    const norm = clean.toLowerCase().replace(/\s+/g, ' ');
    if (norm === this.lastEmittedNorm) return null;
    this.lastEmittedNorm = norm;
    this.emittedCount++;
    return clean;
  }

  public push(delta: string): string[] {
    if (!delta) return [];
    this.buffer += delta;

    const chunks: string[] = [];
    while (true) {
      const targetMinWords = this.emittedCount === 0 ? this.firstMinWords : this.minWords;
      const targetMinChars = this.emittedCount === 0 ? this.firstMinChars : this.minChars;
      const words = this.buffer.trim().split(/\s+/).filter(Boolean);
      const isLongEnough = words.length >= targetMinWords && this.buffer.length >= targetMinChars;
      const isTooLong = this.buffer.length >= this.maxChars;

      // Do not emit tiny fragments before reaching threshold
      if (!isLongEnough && !isTooLong) {
        break;
      }

      // 1. Look for first natural sentence boundary that satisfies minimum size (combining adjacent short sentences)
      const split = findNaturalSentenceSplit(this.buffer);
      if (split) {
        let combined = split.chunk;
        let remainder = split.rest;

        // Accumulate subsequent short sentences if combined chunk is still below minChars & minWords
        while (
          (combined.length < targetMinChars || combined.split(/\s+/).filter(Boolean).length < targetMinWords) &&
          remainder.length > 0
        ) {
          const nextSplit = findNaturalSentenceSplit(remainder);
          if (!nextSplit) break;
          const candidateCombined = `${combined} ${nextSplit.chunk}`;
          if (candidateCombined.length > this.maxChars) break;
          combined = candidateCombined;
          remainder = nextSplit.rest;
        }

        const combinedWords = combined.split(/\s+/).filter(Boolean);
        if ((combined.length < targetMinChars || combinedWords.length < targetMinWords) && !isTooLong) {
          break;
        }

        const accepted = this.acceptChunk(combined);
        if (accepted) chunks.push(accepted);
        this.buffer = remainder;
        continue;
      }

      // 2. If buffer exceeds maxChars with no sentence boundary, split at clause boundary
      if (isTooLong) {
        const clauseMatch = this.buffer.match(/^([\s\S]{80,}?[,;:—–-]+)(?:\s+|$)([\s\S]*)$/);
        if (clauseMatch) {
          const accepted = this.acceptChunk(clauseMatch[1]);
          if (accepted) chunks.push(accepted);
          this.buffer = clauseMatch[2];
          continue;
        }

        const lastSpace = this.buffer.lastIndexOf(' ', this.maxChars);
        if (lastSpace > 60) {
          const accepted = this.acceptChunk(this.buffer.slice(0, lastSpace));
          if (accepted) chunks.push(accepted);
          this.buffer = this.buffer.slice(lastSpace + 1);
          continue;
        }
      }

      break;
    }

    return chunks;
  }

  public flush(): string[] {
    const remaining = this.buffer.trim();
    this.buffer = '';
    const accepted = this.acceptChunk(remaining);
    return accepted ? [accepted] : [];
  }

  public reset(): void {
    this.buffer = '';
    this.emittedCount = 0;
    this.lastEmittedNorm = '';
  }

  public getBuffer(): string {
    return this.buffer;
  }
}

const PROTECTED_TITLE_ABBREVS = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st']);
const PROTECTED_LOWER_ABBREVS = new Set(['etc', 'vol', 'fig', 'approx', 'inc', 'ltd', 'corp', 'co']);

/**
 * Formats text specifically for speech synthesis so Windows SAPI5 / TTS
 * does not insert long ~600-1200ms dead pauses on newlines or full stops.
 * Preserves decimals (e.g. 3.14), URLs/domains (youtube.com), and abbreviations (Dr., Ms.).
 */
export function formatTextForFastSpeech(
  text: string,
  opts: {aggressivePunctuationSmoothing?: boolean} = {}
): string {
  if (!text) return '';

  // 1. Replace line breaks & list bullets with compact comma pauses
  let out = String(text)
    .replace(/\r\n/g, '\n')
    .replace(/\n+\s*(?:[•\-\*]|\d+[.)])\s+/g, ', ')
    .replace(/\n+/g, ', ')
    .replace(/\s*:\s+/g, ', ')
    .replace(/\s*;\s+/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^,\s*/, '')
    .trim();

  // Turn "Sentence.\nNext" -> "Sentence, Next" when smoothing pauses aggressively;
  // otherwise keep sentence period crisp without ".," artifacts.
  if (opts.aggressivePunctuationSmoothing) {
    out = out.replace(/\.+,+/g, ',').replace(/([!?۔؟]),+/g, '$1').replace(/,{2,}/g, ',');
  } else {
    out = out.replace(/([.!?۔؟]),+/g, '$1').replace(/,{2,}/g, ',');
  }

  // 2. For Windows SAPI5 (local SpeechSynthesis), replace mid-sentence full stops with ", "
  // so multi-sentence responses flow briskly (~100ms breath vs ~700ms full-stop silence).
  if (opts.aggressivePunctuationSmoothing) {
    out = out.replace(/(\S+?)\.([ \t]+)(?=[A-Za-z0-9"'(])/g, (full, word: string) => {
      const cleanToken = word.replace(/^[^A-Za-z0-9]+/, '');
      const bare = cleanToken.toLowerCase();
      const isTitleAbbrev = /^[A-Z]/.test(cleanToken) && PROTECTED_TITLE_ABBREVS.has(bare);
      const isDottedAbbrev = /^[a-z](?:\.[a-z])+$/i.test(bare); // e.g., i.e., u.s., a.m.
      if (
        isTitleAbbrev ||
        isDottedAbbrev ||
        PROTECTED_LOWER_ABBREVS.has(bare) ||
        cleanToken.length <= 1 ||
        /^\d+$/.test(bare)
      ) {
        return full;
      }
      return `${word}, `;
    });
    out = out.replace(/,{2,}/g, ',').replace(/\s{2,}/g, ' ').trim();
  }

  return out;
}
