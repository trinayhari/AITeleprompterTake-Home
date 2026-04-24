# AI Teleprompter

A teleprompter that auto-scrolls as you read. Built with Next.js 14, TypeScript, and Tailwind. Uses the browser's Web Speech API for ~100ms on-device transcription — no API keys, no server round-trips.

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:3000 in Chrome or Edge (desktop). Grant microphone access.

`.env.local` is not needed — the app runs entirely on-device.

## How it works

### Transcription (client-side, zero-latency)

[`lib/speechRecognizer.ts`](lib/speechRecognizer.ts) wraps `webkitSpeechRecognition` with `continuous=true` and `interimResults=true`. The browser emits two kinds of transcript:

- **final** — a committed segment the recognizer won't revise.
- **interim** — the in-flight utterance, updated every ~100ms as you speak.

Chrome's recognizer auto-stops on long silences, so the recognizer restarts itself in `onend` while the user is still reading.

### Two cursor indices

[`app/page.tsx`](app/page.tsx) tracks two indices into the script:

- **`finalIndex`** — last word the speaker is confirmed to have said. Advances on final deltas.
- **`interimIndex`** — last word the speaker has probably reached. Recomputed on every interim update, anchored at the last final position so it can't drift.

The teleprompter scrolls toward `interimIndex`, so the screen moves the instant you start forming a word rather than after the transcript commits. Confirmed words dim further when they become final.

### The matcher (handles off-script)

[`lib/scriptMatcher.ts`](lib/scriptMatcher.ts) `computeTokenIndex(recognized, script, baseIndex)`:

1. Takes a forward window of script tokens starting at `baseIndex + 1`, sized to `recognizedWords * 2 + 10`.
2. For each prefix length `i = 1..window.length`, joins the first `i` window tokens and computes the character-level Levenshtein distance to the normalized recognized string.
3. Returns the absolute index of the token at the prefix with minimum distance.

This handles all the "tricky" cases naturally:

- **Ad-libs / rephrases** — extra recognized words inflate every candidate's distance equally, so the prefix that aligns the "anchor" words still wins.
- **Skipped / missing words** — shorter prefixes become closer than longer ones; the minimum slides back.
- **Mispronunciations** — character-level edits are absorbed cheaply.

Algorithm adapted from [jlecomte/voice-activated-teleprompter](https://github.com/jlecomte/voice-activated-teleprompter) (MIT).

### Teleprompter UI

[`components/Teleprompter.tsx`](components/Teleprompter.tsx): large text (~56px), ~5 words per line, 4-line viewport. Three visual tiers:

- `index <= finalIndex` — spoken, heavily dimmed
- `finalIndex < index <= interimIndex` — probable, indigo tint
- `index > interimIndex` — upcoming, full contrast

`useLayoutEffect` smooth-scrolls so the interim word sits ~½ line from the top, leaving 3 lines of upcoming text visible.

## Design trade-offs

- **Web Speech API** is Chrome/Edge-only. The app surfaces an amber banner on other browsers. For a cross-browser production version, swap in a streaming cloud transcription service (Deepgram, OpenAI Realtime) behind the same `handleResult` callback — none of the matching or UI code would change.
- **Levenshtein-prefix matching** is O(N × M) per update where N is window size and M is recognized string length. With the `recognizedWords * 2 + 10` window cap this is trivially fast for scripts up to a few thousand words.
- **Monotonic interim** — we clamp `interimIndex` to never go backwards within the same final anchor, which prevents a jitter when the recognizer briefly revises an interim word mid-utterance.
