"use client";

import clsx from "clsx";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { Tok } from "@/lib/tokenize";

export type TeleprompterProps = {
  scriptTokens: Tok[];
  /** Last token the speaker is confirmed to have said (inclusive, -1 = none). */
  finalIndex: number;
  /**
   * Last token the speaker has probably reached (inclusive). Volatile, can
   * change as interim transcription is refined. Drives auto-scroll.
   */
  interimIndex: number;
  onStop: () => void;
  status?: string;
  statusDetail?: string;
  errored?: boolean;
};

/**
 * Large-text teleprompter. Renders three visual tiers:
 *   - index <= finalIndex      → "spoken" (dimmed)
 *   - finalIndex < index <= interimIndex → "probable" (mid-dim, volatile)
 *   - index > interimIndex     → "upcoming" (full contrast)
 *
 * Scroll target tracks the interim index so the screen moves the instant a
 * word starts being recognized, not after it commits to final.
 */
export function Teleprompter({
  scriptTokens,
  finalIndex,
  interimIndex,
  onStop,
  status,
  statusDetail,
  errored,
}: TeleprompterProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const spanRefs = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    spanRefs.current.length = scriptTokens.length;
  }, [scriptTokens.length]);

  const lineHeightPx = 72;
  const viewportLines = 4;
  const viewportHeight = lineHeightPx * viewportLines;

  // Keep the current-ish word near the top of the viewport by tracking the
  // interim index. We smooth-scroll so rapid interim updates coalesce into
  // one continuous motion rather than teleports.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    if (scriptTokens.length === 0) return;
    const target = Math.max(0, Math.min(scriptTokens.length - 1, interimIndex));
    const span = spanRefs.current[target];
    if (!span) return;
    const offset = span.offsetTop - scroller.offsetTop - lineHeightPx * 0.5;
    scroller.scrollTo({ top: Math.max(0, offset), behavior: "smooth" });
  }, [interimIndex, scriptTokens.length]);

  const empty = scriptTokens.length === 0;

  return (
    <div className="relative flex h-full w-full flex-col">
      <div className="mb-3 text-center text-sm text-neutral-500">
        Read it back, script scrolls automatically
      </div>
      <div className="relative flex flex-1 items-center justify-center rounded-xl border border-neutral-200 bg-white p-6 shadow-sm">
        {empty ? (
          <div className="text-neutral-400">Script is empty.</div>
        ) : (
          <div
            ref={scrollerRef}
            className="no-scrollbar mx-auto w-full max-w-[720px] overflow-hidden px-2 text-5xl font-semibold leading-[72px] tracking-tight"
            style={{ height: viewportHeight }}
          >
            <div style={{ height: lineHeightPx * 0.5 }} />
            <TokenFlow
              tokens={scriptTokens}
              finalIndex={finalIndex}
              interimIndex={interimIndex}
              spanRefs={spanRefs}
            />
            <div style={{ height: viewportHeight }} />
          </div>
        )}

        {status ? (
          <div
            className={clsx(
              "absolute left-4 top-4 rounded-full px-3 py-1 text-xs",
              errored
                ? "bg-red-50 text-red-700"
                : "bg-neutral-100 text-neutral-600"
            )}
          >
            {status}
            {statusDetail ? (
              <span className="ml-1 text-neutral-400">{statusDetail}</span>
            ) : null}
          </div>
        ) : null}

        <button
          onClick={onStop}
          className="absolute bottom-6 left-1/2 -translate-x-1/2 rounded-md bg-rose-200 px-5 py-2 text-sm font-medium text-rose-900 shadow hover:bg-rose-300"
        >
          Stop
        </button>
      </div>
    </div>
  );
}

function TokenFlow({
  tokens,
  finalIndex,
  interimIndex,
  spanRefs,
}: {
  tokens: Tok[];
  finalIndex: number;
  interimIndex: number;
  spanRefs: React.MutableRefObject<Array<HTMLSpanElement | null>>;
}) {
  return useMemo(() => {
    return (
      <>
        {tokens.map((t, i) => {
          const isFinal = i <= finalIndex;
          const isInterim = !isFinal && i <= interimIndex;
          return (
            <span
              key={i}
              ref={(el) => {
                spanRefs.current[i] = el;
              }}
              className={clsx(
                "transition-[opacity,color] duration-150",
                isFinal && "opacity-25 text-neutral-500",
                isInterim && "opacity-60 text-indigo-700",
                !isFinal && !isInterim && "opacity-95"
              )}
            >
              {t.word}
              {i < tokens.length - 1 ? " " : ""}
            </span>
          );
        })}
      </>
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokens, finalIndex, interimIndex]);
}
