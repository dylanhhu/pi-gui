import type { ReactNode } from "react";
import { CopyIcon, FolderIcon, SearchIcon } from "../../../ui/icons";
import { VerticalScrollFade } from "../../../ui/scroll-fade-block";
import { copyToolText } from "./clipboard";
import {
  oneLine,
  shortenPath,
  splitTrailingNotice,
  toolOutputText,
  toolStatusMeta,
} from "./describe";
import type { ResolvedToolRow, ToolCallContext } from "./types";

/** Pi's search tools. Matched exactly: an extension tool named `grep_all` is not one. */
const GREP = "grep";
const FIND = "find";
const LS = "ls";
const SEARCH_TOOLS = new Set([GREP, FIND, LS]);

/** The sentences Pi writes instead of an empty list. */
const EMPTY_RESULTS = new Set([
  "No matches found",
  "No files found matching pattern",
  "(empty directory)",
]);

/** The notices these tools append: a match, result or entry cap, or a size cap. */
const SEARCH_NOTICE = /limit reached|lines truncated/i;

export interface SearchCall {
  /** Which of Pi's search tools this is. */
  readonly tool: "grep" | "find" | "ls";
  /** The invocation, shortened for the collapsed line. */
  readonly summary: string;
  /** The same invocation with the path a reader can copy. */
  readonly title: string;
}

/**
 * The invocation as a person types it: `grep /finish/ in src (src/**\/*.ts)`, `find *.ts in
 * apps/desktop`, `ls apps/desktop/src`. A call missing the argument that names it falls back to
 * the label Pi recorded.
 */
export function searchCall(
  toolName: string,
  input: unknown,
  fallbackLabel: string,
): SearchCall | undefined {
  if (!SEARCH_TOOLS.has(toolName)) {
    return undefined;
  }
  const record =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  const rawPath = text(record.path) ?? ".";
  const pattern = text(record.pattern);
  if (toolName === LS) {
    return { tool: LS, summary: `ls ${shortenPath(rawPath)}`, title: `ls ${rawPath}` };
  }
  if (!pattern) {
    return { tool: toolName as "grep" | "find", summary: fallbackLabel, title: fallbackLabel };
  }
  if (toolName === FIND) {
    return invocation("find", pattern, rawPath);
  }
  const glob = text(record.glob);
  return invocation("grep", `/${pattern}/`, rawPath, glob ? ` (${glob})` : "");
}

function invocation(
  tool: SearchCall["tool"],
  argument: string,
  rawPath: string,
  suffix = "",
): SearchCall {
  return {
    tool,
    summary: `${tool}${argument ? ` ${argument}` : ""} in ${shortenPath(rawPath)}${suffix}`,
    title: `${tool}${argument ? ` ${argument}` : ""} in ${rawPath}${suffix}`,
  };
}

export interface GrepLine {
  readonly path: string;
  readonly line: number;
  readonly text: string;
  /** A surrounding line from the call's `context`, not a match itself. */
  readonly context: boolean;
}

/**
 * `grep`'s result lines: `path:line: text` for a match and `path-line- text` for context. A
 * path cannot be told apart from a long one that contains the separator itself, so the row only
 * relies on this for display; anything that does not parse falls back to the raw text.
 */
export function grepLines(text: string): readonly GrepLine[] {
  const lines: GrepLine[] = [];
  for (const raw of text.split("\n")) {
    const match = raw.match(/^(.*?):(\d+): (.*)$/);
    const context = match ? undefined : raw.match(/^(.*?)-(\d+)- (.*)$/);
    const parsed = match ?? context;
    if (!parsed) {
      continue;
    }
    lines.push({
      path: parsed[1] ?? "",
      line: Number(parsed[2]),
      text: parsed[3] ?? "",
      context: !match,
    });
  }
  return lines;
}

/** The lines a `find` or `ls` result lists, or none when Pi answered with an empty-result sentence. */
export function searchEntries(text: string): readonly string[] {
  if (EMPTY_RESULTS.has(text.trim())) {
    return [];
  }
  return text.split("\n").filter((line) => line.trim() !== "");
}

/** `1 match`, `42 matches`, or a tool-specific word for none. */
function countLabel(tool: SearchCall["tool"], count: number): string {
  if (count === 0) {
    return tool === GREP ? "no matches" : tool === FIND ? "no files" : "empty";
  }
  if (tool === GREP) {
    return count === 1 ? "1 match" : `${count} matches`;
  }
  const noun = tool === FIND ? ["file", "files"] : ["entry", "entries"];
  return count === 1 ? `1 ${noun[0]}` : `${count} ${noun[1]}`;
}

interface SearchResultView {
  /** What the metadata line says before the status, when the result can be counted. */
  readonly count?: string;
  /** The result without Pi's notice, which is shown as the row's footer instead. */
  readonly copyText: string;
  readonly body: () => ReactNode;
}

/**
 * Pi's search rows. The collapsed line is the invocation; expanding lists what it found, grouped
 * by file for `grep`, and Pi's truncation notice becomes the row's footer rather than one more
 * result line. Nothing streams here, so the result text is all there is.
 */
export function resolveSearchRow(context: ToolCallContext): ResolvedToolRow | undefined {
  const { item, extensionLabel } = context;
  if (extensionLabel !== undefined) {
    return undefined;
  }
  const call = searchCall(item.toolName, item.input, item.label);
  if (!call) {
    return undefined;
  }
  const raw = toolOutputText(item.output);
  const result = raw === undefined ? undefined : searchResult(call.tool, raw);

  return {
    kind: "search",
    glyph: call.tool === LS ? <FolderIcon /> : <SearchIcon />,
    summary: <code className="timeline-tool__command">{oneLine(call.summary)}</code>,
    title: call.title,
    meta: result?.count
      ? `${result.count} · ${toolStatusMeta(item.status, item.durationMs)}`
      : toolStatusMeta(item.status, item.durationMs),
    body: result ? result.body : undefined,
  };
}

function searchResult(tool: SearchCall["tool"], raw: string): SearchResultView {
  const { text, notice } = splitTrailingNotice(raw, SEARCH_NOTICE);
  if (tool === GREP) {
    const lines = grepLines(text);
    // A result that parses into nothing keeps its own text and claims no count.
    const countable = lines.length > 0 || searchEntries(text).length === 0;
    const count = lines.filter((line) => !line.context).length;
    return {
      ...(countable ? { count: countLabel(tool, count) } : {}),
      copyText: text,
      body: () => renderGrepBody(lines, text, notice),
    };
  }
  const entries = searchEntries(text);
  return {
    count: countLabel(tool, entries.length),
    copyText: text,
    body: () => renderEntriesBody(entries, text, notice, tool === LS),
  };
}

function renderGrepBody(lines: readonly GrepLine[], text: string, notice: string | undefined) {
  return (
    <>
      {copyAction(text)}
      {lines.length === 0 ? (
        plainResult(text)
      ) : (
        <VerticalScrollFade className="timeline-tool__scroll">
          {groupByPath(lines).map(([path, group]) => (
            <section className="timeline-tool__match-group" key={path}>
              <div className="timeline-tool__match-path">{path}</div>
              <div className="timeline-tool__matches">
                {group.map((line, index) => (
                  <div
                    className={`timeline-tool__match${line.context ? " timeline-tool__match--context" : ""}`}
                    key={`${line.line}:${index}`}
                  >
                    <span className="timeline-tool__match-line">{line.line}</span>
                    <span className="timeline-tool__match-text">{line.text}</span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </VerticalScrollFade>
      )}
      {notice ? <div className="timeline-tool__footer">{notice}</div> : null}
    </>
  );
}

function renderEntriesBody(
  entries: readonly string[],
  text: string,
  notice: string | undefined,
  markDirectories: boolean,
) {
  return (
    <>
      {copyAction(text)}
      {entries.length === 0 ? (
        plainResult(text)
      ) : (
        <VerticalScrollFade as="ul" className="timeline-tool__entries timeline-tool__scroll">
          {entries.map((entry, index) => (
            <li
              className={`timeline-tool__entry${
                markDirectories && entry.endsWith("/") ? " timeline-tool__entry--dir" : ""
              }`}
              key={`${entry}:${index}`}
            >
              {entry}
            </li>
          ))}
        </VerticalScrollFade>
      )}
      {notice ? <div className="timeline-tool__footer">{notice}</div> : null}
    </>
  );
}

/** A result the row has no structure for: Pi's own sentence, or text this parser cannot read. */
function plainResult(text: string) {
  return text ? (
    <VerticalScrollFade as="pre" className="timeline-tool__pre timeline-tool__scroll">
      {text}
    </VerticalScrollFade>
  ) : null;
}

function copyAction(text: string) {
  return (
    <div className="timeline-tool__body-actions">
      <button
        className="icon-button timeline-tool__copy"
        type="button"
        onClick={() => copyToolText(text)}
        aria-label="Copy"
      >
        <CopyIcon />
      </button>
    </div>
  );
}

/** Matches in the order the search reported them, with each file's lines kept together. */
function groupByPath(
  lines: readonly GrepLine[],
): readonly (readonly [string, readonly GrepLine[]])[] {
  const groups = new Map<string, GrepLine[]>();
  for (const line of lines) {
    const group = groups.get(line.path);
    if (group) {
      group.push(line);
    } else {
      groups.set(line.path, [line]);
    }
  }
  return [...groups.entries()];
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
