import { useEffect, useRef, useState } from 'react';
import { BigButton, ScanGroup, useSettings } from '@access-suite/access-ui';
import { AiError, INTENTS, generate, type Intent, type ProviderConfig } from '@access-suite/ai';

type Status = { kind: 'idle' } | { kind: 'loading'; intent: Intent } | { kind: 'error'; message: string };

/**
 * Pick an intent → get up to 3 full sentences → select one → (by default)
 * check it once more → speak it. The check step keeps a stray dwell or scan
 * selection from speaking words the user didn't choose; it can be turned off
 * in Settings. Only rendered when an AI provider is configured.
 */
export function Suggestions({
  config,
  words,
  context,
  onChoose,
}: {
  config: ProviderConfig;
  words: string[];
  /** What was just said to the user; lets suggestions answer it, even before any word is picked. */
  context?: string;
  onChoose: (sentence: string) => void;
}) {
  const [results, setResults] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [checking, setChecking] = useState<string | null>(null);
  const { settings } = useSettings();
  const speakRef = useRef<HTMLButtonElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const backTo = useRef<string | null>(null);

  // Keep keyboard and switch users' place: the check step takes focus when it
  // opens, and going back returns focus to the sentence that was being checked.
  useEffect(() => {
    if (checking !== null) {
      speakRef.current?.focus();
    } else if (backTo.current !== null) {
      const target = backTo.current;
      backTo.current = null;
      const buttons = sectionRef.current?.querySelectorAll<HTMLButtonElement>('.suggestion') ?? [];
      Array.from(buttons)
        .find((b) => b.textContent === target)
        ?.focus();
    }
  }, [checking]);
  const abortRef = useRef<AbortController | null>(null);

  // The parent remounts this component (via `key`) whenever the selection
  // changes, which clears stale suggestions; cancel any request in flight.
  useEffect(() => () => abortRef.current?.abort(), []);

  const run = async (intent: Intent) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setStatus({ kind: 'loading', intent });
    setResults([]);
    setChecking(null);
    try {
      const out = await generate(config, { words, intent, n: 3, context }, { signal: ac.signal });
      if (ac.signal.aborted) return;
      setResults(out);
      setStatus({ kind: 'idle' });
    } catch (err) {
      if (err instanceof AiError && err.code === 'aborted') return;
      setStatus({ kind: 'error', message: err instanceof Error ? err.message : 'Something went wrong.' });
    }
  };

  const disabled = words.length === 0 && !context;

  return (
    <section ref={sectionRef} className="suggest" aria-labelledby="suggest-heading">
      <h2 id="suggest-heading" className="section-title">
        Make it a sentence {config.provider === 'demo' && <span className="badge">demo</span>}
      </h2>
      <ScanGroup label="Make it a sentence: choose a type" className="suggest__intents">
        {INTENTS.map((i) => (
          <BigButton
            key={i.id}
            onClick={() => run(i.id)}
            disabled={disabled}
            aria-pressed={status.kind === 'loading' && status.intent === i.id}
          >
            {i.label}
          </BigButton>
        ))}
      </ScanGroup>
      <div aria-live="polite" className="suggest__status">
        {disabled && <span className="muted">Pick a word or two first.</span>}
        {!disabled && words.length === 0 && status.kind === 'idle' && results.length === 0 && (
          <span className="muted">Choose a type to get replies, or pick words first to steer them.</span>
        )}
        {status.kind === 'loading' && <span>Thinking…</span>}
        {status.kind === 'error' && <span className="error">{status.message}</span>}
        {results.length > 0 && <span className="visually-hidden">{results.length} suggestions ready.</span>}
      </div>
      {results.length > 0 && checking === null && (
        <>
          <p className="muted suggest__note">Written by AI. Check that each one says what you mean.</p>
          <ScanGroup label="Suggested sentences" layout="stack" className="suggest__results">
            {results.map((s) => (
              <BigButton
                key={s}
                className="suggestion"
                onClick={() => (settings.aiConfirm ? setChecking(s) : onChoose(s))}
              >
                {s}
              </BigButton>
            ))}
          </ScanGroup>
        </>
      )}
      {checking !== null && (
        <div className="suggest__check">
          <p className="suggest__check-text" aria-live="polite">
            <span className="visually-hidden">Check this AI sentence: </span>
            {checking}
          </p>
          <ScanGroup label="Check this sentence">
            <BigButton
              ref={speakRef}
              variant="primary"
              onClick={() => {
                const s = checking;
                setChecking(null);
                onChoose(s);
              }}
            >
              Speak it
            </BigButton>
            <BigButton
              onClick={() => {
                backTo.current = checking;
                setChecking(null);
              }}
            >
              Back to choices
            </BigButton>
          </ScanGroup>
        </div>
      )}
    </section>
  );
}
