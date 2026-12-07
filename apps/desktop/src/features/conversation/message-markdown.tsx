import {
  Children,
  Fragment,
  isValidElement,
  memo,
  useMemo,
  type ReactNode,
  type ThHTMLAttributes,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { HorizontalScrollFade } from "../../ui/horizontal-scroll-fade";
import { MermaidDiagram } from "./mermaid-diagram";
import { isMermaidCodeClassName } from "./mermaid-sizing";
import { remarkTableColumnHints } from "./table-column-hints";
import { softBreakSegments } from "./table-soft-breaks";
import { HighlightedCodeBlock } from "../../ui/highlighted-code-block";
import { languageForFence } from "../../ui/syntax-highlight";
import {
  remarkWorkspaceFileLines,
  workspaceFileLineFromAnchorProps,
  type WorkspaceFileLine,
} from "./workspace-file-line";

const REMARK_PLUGINS = [remarkGfm, remarkTableColumnHints()];

function markdownComponents(
  onOpenWorkspaceFileLine?: (target: WorkspaceFileLine) => void,
): Components {
  return {
    code: ({ className, children }) => {
      const code = String(children).replace(/\n$/, "");
      if (isMermaidCodeClassName(className)) {
        return <MermaidDiagram code={code} />;
      }
      return (
        <HighlightedCodeBlock
          className={className}
          code={code}
          language={fenceLanguage(className)}
        />
      );
    },
    pre: ({ children }) => {
      if (hasMermaidChild(children)) {
        return <>{children}</>;
      }
      return <pre>{children}</pre>;
    },
    a: ({ href, children, ...props }) => {
      const file = onOpenWorkspaceFileLine ? workspaceFileLineFromAnchorProps(props) : null;
      if (file && onOpenWorkspaceFileLine) {
        return (
          <button
            className="message__file-link"
            data-end-line={file.endLine}
            data-line={file.line}
            data-path={file.path}
            data-testid="workspace-file-link"
            type="button"
            onClick={() => onOpenWorkspaceFileLine(file)}
          >
            {children}
          </button>
        );
      }
      return (
        <a href={href} rel="noreferrer" target="_blank">
          {children}
        </a>
      );
    },
    table: ({ children }) => (
      <HorizontalScrollFade className="message__table-scroll">
        <table>{children}</table>
      </HorizontalScrollFade>
    ),
    th: (props) => tableCell("th", props),
    td: (props) => tableCell("td", props),
  };
}

/**
 * Renders a table cell, adding zero-width break opportunities inside long tokens
 * (`snake_case` names, dotted paths, hex blobs). Table columns are sized by their
 * widest unbreakable token, so one 32-character checksum can otherwise starve the
 * prose column beside it. `<wbr>` is a DOM element with no text content, so copied
 * cells still read back as the original identifier.
 */
function tableCell(Tag: "th" | "td", props: TableCellProps) {
  const { node, children, ...rest } = props;
  void node;
  return <Tag {...rest}>{withSoftBreaks(children)}</Tag>;
}

/** `node` is react-markdown's hast element; it must not reach the DOM. */
type TableCellProps = ThHTMLAttributes<HTMLTableCellElement> & { node?: unknown };

/** Adds `<wbr>` inside long tokens of each string child; elements keep their own text. */
function withSoftBreaks(children: ReactNode): ReactNode {
  return Children.map(children, (child) =>
    typeof child === "string" ? breakLongTokens(child) : child,
  );
}

function breakLongTokens(text: string): ReactNode {
  return text.split(/(\s+)/).map((piece, index) => {
    const segments = softBreakSegments(piece);
    if (segments.length <= 1) {
      return piece;
    }
    return (
      <Fragment key={index}>
        {segments.map((segment, segmentIndex) => (
          <Fragment key={segmentIndex}>
            {segment}
            {segmentIndex < segments.length - 1 ? <wbr /> : null}
          </Fragment>
        ))}
      </Fragment>
    );
  });
}

const PLAIN_MARKDOWN_COMPONENTS = markdownComponents();

/** `language-ts` on a fence, mapped to the Shiki grammar that can colour it. */
function fenceLanguage(className: string | undefined): string | null {
  const match = /(?:^|\s)language-([^\s]+)/.exec(className ?? "");
  return languageForFence(match?.[1]);
}

function hasMermaidChild(children: ReactNode): boolean {
  return Children.toArray(children).some(
    (child) =>
      isValidElement<{ className?: unknown }>(child) &&
      isMermaidCodeClassName(child.props.className),
  );
}

// Memoized: remark parsing is the dominant render cost on long threads, and the
// timeline re-renders on every streaming tick. `text` is a string, so shallow
// comparison skips the re-parse for every message except the one still growing.
export const MessageMarkdown = memo(function MessageMarkdown({
  text,
  workspacePath,
  onOpenWorkspaceFileLine,
  annotationRoot = false,
}: {
  readonly text: string;
  /** Marks this text as what transcript annotations anchor to. */
  readonly annotationRoot?: boolean;
  readonly workspacePath?: string;
  readonly onOpenWorkspaceFileLine?: (target: WorkspaceFileLine) => void;
}) {
  const components = useMemo(
    () =>
      onOpenWorkspaceFileLine
        ? markdownComponents(onOpenWorkspaceFileLine)
        : PLAIN_MARKDOWN_COMPONENTS,
    [onOpenWorkspaceFileLine],
  );
  const remarkPlugins = useMemo(
    () =>
      onOpenWorkspaceFileLine
        ? [remarkGfm, remarkWorkspaceFileLines(workspacePath ?? null), remarkTableColumnHints()]
        : REMARK_PLUGINS,
    [onOpenWorkspaceFileLine, workspacePath],
  );
  return (
    <div className="message__content" data-annotation-root={annotationRoot ? "" : undefined}>
      <ReactMarkdown components={components} remarkPlugins={remarkPlugins}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
