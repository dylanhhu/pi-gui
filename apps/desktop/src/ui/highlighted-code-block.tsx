import { useEffect, useMemo } from "react";
import { useActiveTheme } from "./active-theme";
import {
  ensureLanguage,
  highlightBlock,
  useHighlighterReady,
  useLanguageReady,
} from "./syntax-highlight";

/**
 * A fenced code block coloured by the active code theme. Renders the plain text
 * until the highlighter and its grammar are ready, and stays plain for
 * languages or blocks outside the highlight budget.
 *
 * Lines are tokenised as one block so multi-line constructs keep their context,
 * then emitted inline with real newlines, which selection and copy read back as
 * the original source.
 */
export function HighlightedCodeBlock({
  className,
  code,
  language,
}: {
  readonly className?: string;
  readonly code: string;
  readonly language: string | null;
}) {
  const { syntaxTheme } = useActiveTheme();
  const ready = useHighlighterReady();
  const languageReady = useLanguageReady(language);

  // `ready` is a dependency: on first mount the highlighter may still be
  // starting, and ensureLanguage cannot load a grammar before it exists.
  useEffect(() => {
    if (ready && language) ensureLanguage(language);
  }, [ready, language]);

  const lines = useMemo(
    () => (ready && languageReady && language ? highlightBlock(code, language, syntaxTheme) : null),
    [ready, languageReady, language, code, syntaxTheme],
  );

  if (!lines) {
    return <code className={className}>{code}</code>;
  }

  return (
    <code className={className}>
      {lines.map((tokens, lineIndex) => (
        <span key={lineIndex}>
          {tokens.map((token, tokenIndex) =>
            token.color || token.fontStyle ? (
              <span key={tokenIndex} style={{ color: token.color, fontStyle: token.fontStyle }}>
                {token.content}
              </span>
            ) : (
              token.content
            ),
          )}
          {lineIndex < lines.length - 1 ? "\n" : null}
        </span>
      ))}
    </code>
  );
}
