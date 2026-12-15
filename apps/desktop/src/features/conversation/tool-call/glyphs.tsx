import { DiffIcon, FileIcon, SparkIcon, TerminalIcon } from "../../../ui/icons";
import { isFileChangeToolName } from "./describe";

/** The glyph a toolkit name suggests, for tools with no presentation of their own. */
export function toolGlyph(toolName: string) {
  if (isFileChangeToolName(toolName)) {
    return <DiffIcon />;
  }
  if (/bash|shell|exec|terminal|command|run/i.test(toolName)) {
    return <TerminalIcon />;
  }
  if (/read|view|cat|open|file|glob|grep|search|ls/i.test(toolName)) {
    return <FileIcon />;
  }
  return <SparkIcon />;
}
