import { distance as levenshtein } from "fastest-levenshtein";
import { normalize, type Tok } from "./tokenize";

/**
 * Given a recognized-speech string and the full script tokens, figure out
 * which script token the speaker is currently on. Returns the absolute index
 * into `script` of the last token the speaker has reached, or `baseIndex`
 * unchanged if no confident match exists.
 *
 * Approach (adapted from jlecomte/voice-activated-teleprompter):
 *   1. Take a forward window of script tokens starting just after baseIndex.
 *     Window size scales with how much the speaker has said.
 *   2. For each prefix length i of that window (joined with spaces), compute
 *     the character-level Levenshtein distance to the recognized string.
 *   3. The prefix whose distance is smallest is the best match; the speaker
 *     is at the absolute index of its last token.
 *
 * This handles all three tricky cases naturally:
 *   - Ad-libs / rephrases: extra recognized words grow the distance the same
 *     way for every prefix, so the prefix that matches the "anchor" words
 *     still wins.
 *   - Missing / skipped words: a shorter prefix becomes closer than a long
 *     one, and the minimum slides back accordingly.
 *   - Mispronunciations: character-level edits are absorbed cheaply.
 */
export function computeTokenIndex(
  recognized: string,
  script: Tok[],
  baseIndex: number
): number {
  const clampedBase = Math.max(-1, Math.min(script.length - 1, baseIndex));

  const recognizedNorm = normalize(recognized);
  if (!recognizedNorm) return clampedBase;

  // Count words in the recognized string to size the search window.
  const recognizedWords = recognizedNorm.split(/\s+/).filter(Boolean);
  if (recognizedWords.length === 0) return clampedBase;

  const start = clampedBase + 1;
  if (start >= script.length) return clampedBase;

  // jlecomte uses `recognized * 2 + 10` as the window; we do the same.
  const windowSize = recognizedWords.length * 2 + 10;
  const end = Math.min(script.length, start + windowSize);
  const window = script.slice(start, end);

  const comparison = recognizedWords.join(" ");

  let bestIdx = 0;
  let bestDist = Infinity;
  let acc = "";
  for (let i = 0; i < window.length; i++) {
    acc = acc ? `${acc} ${window[i].norm}` : window[i].norm;
    const d = levenshtein(comparison, acc);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }

  return start + bestIdx;
}
