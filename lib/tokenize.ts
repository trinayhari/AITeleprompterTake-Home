export type Tok = {
  /** Original word as it appears (including case, but without surrounding whitespace). */
  word: string;
  /** Normalized form used for matching: lowercased, stripped of punctuation. */
  norm: string;
  /** Index of the first character of this token in the original input. */
  start: number;
  /** Index one past the last character of this token in the original input. */
  end: number;
};

/** Lowercase and strip characters that aren't letters/digits/apostrophes. */
export function normalize(word: string): string {
  return word
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9']/g, "")
    .replace(/^'+|'+$/g, "");
}

/**
 * Split text into word tokens. Keeps track of source offsets so the UI can
 * reconstruct the original spacing/punctuation around each word.
 */
export function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[0];
    const norm = normalize(raw);
    if (!norm) continue;
    out.push({ word: raw, norm, start: m.index, end: m.index + raw.length });
  }
  return out;
}
