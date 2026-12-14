/**
 * Pasting a web link over a selection keeps the selected text as the link label, and
 * pasting one over an existing Markdown link retargets that link. Everything else falls
 * through to the browser's own paste, so plain URLs still land as plain URLs.
 */

import { fromMarkdown } from "mdast-util-from-markdown";
import type { Nodes } from "mdast";

export interface MarkdownLinkPasteInput {
  readonly draft: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  readonly clipboardText: string;
}

export type ComposerLinkPasteOutcome =
  /** Not a link paste; the caller delegates to its ordinary paste handling. */
  | { readonly kind: "ignored" }
  /** The textarea edit already landed and React picked it up through its input event. */
  | { readonly kind: "native" }
  /** The textarea edit has to be applied through the controlled draft value. */
  | { readonly kind: "manual"; readonly draft: string; readonly caret: number };

interface ComposerPasteEvent {
  readonly clipboardData: DataTransfer | null;
  readonly target: EventTarget | null;
  preventDefault: () => void;
}

const WEB_URL_PREFIX = /^https?:\/\//i;
/** Anything in here needs the `<...>` destination form to survive Markdown parsing. */
const POINTY_DESTINATION_NEEDED = /[\s()<>]/;

/** The Markdown link that replaces the selection, or null when the paste stays untouched. */
export function buildMarkdownLinkPaste(input: MarkdownLinkPasteInput): string | null {
  const url = pastedWebUrl(input.clipboardText);
  if (!url) {
    return null;
  }
  const start = clampIndex(input.selectionStart, input.draft.length);
  const end = clampIndex(input.selectionEnd, input.draft.length);
  if (end <= start) {
    return null;
  }
  const selection = input.draft.slice(start, end);
  if (selection.trim() === "") {
    return null;
  }
  const existingLabel = parseMarkdownLinkLabel(selection);
  const label = existingLabel ?? escapeLinkLabel(selection);
  return `[${label}](${markdownDestination(url)})`;
}

/**
 * Rewrites the selection when the paste is a single web URL over selected composer text.
 * `manual` results carry the new draft because a textarea that keeps no undo entry for a
 * programmatic edit cannot be updated any other way without losing the user's typing.
 */
export function pasteMarkdownLink(
  event: ComposerPasteEvent,
  textarea: HTMLTextAreaElement | null,
  draft: string,
): ComposerLinkPasteOutcome {
  if (!textarea || event.target !== textarea) {
    return { kind: "ignored" };
  }
  const clipboardData = event.clipboardData;
  if (!clipboardData || (clipboardData.files?.length ?? 0) > 0) {
    return { kind: "ignored" };
  }
  const selectionStart = textarea.selectionStart;
  const selectionEnd = textarea.selectionEnd;
  const link = buildMarkdownLinkPaste({
    draft,
    selectionStart,
    selectionEnd,
    clipboardText: clipboardData.getData("text/plain"),
  });
  if (!link) {
    return { kind: "ignored" };
  }
  event.preventDefault();
  if (replaceSelectionAsUndoableEdit(textarea, link)) {
    return { kind: "native" };
  }
  return {
    kind: "manual",
    draft: `${draft.slice(0, selectionStart)}${link}${draft.slice(selectionEnd)}`,
    caret: selectionStart + link.length,
  };
}

/**
 * Editing through the textarea keeps the rewrite in the textarea's own undo stack and
 * fires the input event a controlled textarea reads, so Cmd+Z still undoes the wrap
 * instead of an older keystroke.
 */
function replaceSelectionAsUndoableEdit(textarea: HTMLTextAreaElement, text: string): boolean {
  if (textarea !== textarea.ownerDocument.activeElement) {
    return false;
  }
  const { execCommand } = textarea.ownerDocument;
  if (typeof execCommand !== "function") {
    return false;
  }
  try {
    return execCommand.call(textarea.ownerDocument, "insertText", false, text);
  } catch {
    return false;
  }
}

function pastedWebUrl(clipboardText: string): string | null {
  const trimmed = clipboardText.trim();
  if (trimmed === "" || /\s/.test(trimmed)) {
    return null;
  }
  const candidate =
    trimmed.startsWith("<") && trimmed.endsWith(">") ? trimmed.slice(1, -1) : trimmed;
  if (!WEB_URL_PREFIX.test(candidate)) {
    return null;
  }
  try {
    new URL(candidate);
  } catch {
    return null;
  }
  return candidate;
}

/**
 * A destination only needs wrapping when bare Markdown would break on it; pointy
 * brackets carry parens, spaces and angle brackets through verbatim.
 */
function markdownDestination(url: string): string {
  if (!POINTY_DESTINATION_NEEDED.test(url)) {
    return url;
  }
  return `<${url.replaceAll("<", "%3C").replaceAll(">", "%3E")}>`;
}

function escapeLinkLabel(label: string): string {
  let escaped = "";
  for (let index = 0; index < label.length; index += 1) {
    const char = label[index] as string;
    if (char === "\\" && isBracket(label[index + 1])) {
      escaped += char + (label[index + 1] as string);
      index += 1;
      continue;
    }
    escaped += isBracket(char) ? `\\${char}` : char;
  }
  return escaped;
}

function isBracket(char: string | undefined): boolean {
  return char === "[" || char === "]";
}

/**
 * Label of the selection when it is exactly one inline link, kept as source text so
 * emphasis, code spans and escapes survive rather than being re-spelled. A Markdown
 * parser decides what counts as a link, which keeps bracket scanning out of the guess.
 */
function parseMarkdownLinkLabel(selection: string): string | null {
  if (!selection.startsWith("[") && !selection.startsWith("<")) {
    return null;
  }
  let tree: Nodes;
  try {
    tree = fromMarkdown(selection);
  } catch {
    return null;
  }
  if (tree.type !== "root" || tree.children.length !== 1) {
    return null;
  }
  const block = tree.children[0];
  if (!block || block.type !== "paragraph" || block.children.length !== 1) {
    return null;
  }
  const link = block.children[0];
  if (!link || link.type !== "link" || !link.position) {
    return null;
  }
  if (link.position.start.offset !== 0 || link.position.end.offset !== selection.length) {
    return null;
  }
  const firstChild = link.children[0];
  const lastChild = link.children[link.children.length - 1];
  const labelStart = firstChild?.position?.start.offset;
  const labelEnd = lastChild?.position?.end.offset;
  if (labelStart === undefined || labelEnd === undefined) {
    return "";
  }
  return selection.slice(labelStart, labelEnd);
}

function clampIndex(index: number, length: number): number {
  return Math.min(Math.max(index, 0), length);
}
