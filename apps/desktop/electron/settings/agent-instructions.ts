import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import {
  DEFAULT_AGENT_INSTRUCTIONS_FILE_NAME,
  type AgentInstructionsSaveInput,
  type AgentInstructionsSaveResult,
  type AgentInstructionsSnapshot,
} from "../../contracts/ipc";
import { writeTextFileAtomicQueued } from "../persistence/atomic-file-write";

/**
 * pi's context-file candidates for one directory, in its own precedence order
 * (`loadContextFileFromDir` in `@earendil-works/pi-coding-agent`). The first file
 * that exists is the one pi loads, so Settings edits that file rather than always
 * `AGENTS.md`: creating `AGENTS.md` beside an existing `CLAUDE.md` would shadow it.
 */
export const AGENT_INSTRUCTIONS_FILES = [
  "AGENTS.override.md",
  "AGENTS.md",
  "AGENTS.MD",
  "CLAUDE.md",
  "CLAUDE.MD",
] as const;

/** Bounds the editor and the file it writes; pi itself reads any size. */
export const AGENT_INSTRUCTIONS_MAX_BYTES = 1024 * 1024;

/**
 * pi's agent directory, `~/.pi/agent` unless `PI_CODING_AGENT_DIR` overrides it.
 * Resolved here rather than imported from the ESM-only runtime, matching how the
 * app already resolves `settings.json`.
 */
export function resolveAgentDir(environment: NodeJS.ProcessEnv = process.env): string {
  const override = environment.PI_CODING_AGENT_DIR;
  if (!override) {
    return join(homedir(), ".pi", "agent");
  }
  return override.startsWith("~") ? join(homedir(), override.slice(1)) : override;
}

/** Shows a path under the home directory as `~/…`, the way pi's docs name it. */
export function withHomeAsTilde(path: string): string {
  const home = homedir();
  return path === home || path.startsWith(`${home}${sep}`) ? `~${path.slice(home.length)}` : path;
}

interface ResolvedInstructionsFile {
  readonly fileName: string;
  readonly path: string;
  readonly size: number;
  readonly modifiedAtMs: number;
}

async function resolveInstructionsFile(
  agentDir: string,
): Promise<ResolvedInstructionsFile | undefined> {
  for (const fileName of AGENT_INSTRUCTIONS_FILES) {
    const path = join(agentDir, fileName);
    try {
      const info = await stat(path);
      if (info.isFile()) {
        return { fileName, path, size: info.size, modifiedAtMs: info.mtimeMs };
      }
    } catch {
      // Missing or unreadable: pi skips the candidate and tries the next one.
    }
  }
  return undefined;
}

function byteLength(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

function formatMegabytes(bytes: number): string {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Reads and writes the global context file pi loads from its agent directory.
 * Taking the directory as a constructor argument keeps tests independent of the
 * real home directory; the app store passes {@link resolveAgentDir}.
 */
export class AgentInstructionsStore {
  constructor(private readonly agentDir: string) {}

  async read(): Promise<AgentInstructionsSnapshot> {
    const resolved = await resolveInstructionsFile(this.agentDir);
    if (!resolved) {
      const path = join(this.agentDir, DEFAULT_AGENT_INSTRUCTIONS_FILE_NAME);
      return {
        path: withHomeAsTilde(path),
        fileName: DEFAULT_AGENT_INSTRUCTIONS_FILE_NAME,
        contents: "",
        exists: false,
        tooLarge: false,
      };
    }

    const snapshot = {
      path: withHomeAsTilde(resolved.path),
      fileName: resolved.fileName,
      exists: true,
      modifiedAtMs: resolved.modifiedAtMs,
    };
    if (resolved.size > AGENT_INSTRUCTIONS_MAX_BYTES) {
      return { ...snapshot, contents: "", tooLarge: true };
    }
    try {
      return { ...snapshot, contents: await readFile(resolved.path, "utf8"), tooLarge: false };
    } catch (error) {
      return {
        ...snapshot,
        contents: "",
        tooLarge: false,
        readError: describeError(error),
      };
    }
  }

  async write(input: AgentInstructionsSaveInput): Promise<AgentInstructionsSaveResult> {
    const bytes = byteLength(input.contents);
    if (bytes > AGENT_INSTRUCTIONS_MAX_BYTES) {
      return {
        saved: false,
        reloadDeferred: false,
        error: `Instructions must be ${formatMegabytes(
          AGENT_INSTRUCTIONS_MAX_BYTES,
        )} or less; this is ${formatMegabytes(bytes)}.`,
      };
    }

    const resolved = await resolveInstructionsFile(this.agentDir);
    if (resolved && resolved.fileName !== input.fileName) {
      return {
        saved: false,
        reloadDeferred: false,
        error: `Pi now loads ${resolved.fileName} from your agent directory instead of ${input.fileName}. Revert to edit that file instead.`,
      };
    }
    if (!resolved && input.modifiedAtMs !== undefined) {
      return {
        saved: false,
        reloadDeferred: false,
        error: `${input.fileName} was removed from your agent directory since this page loaded. Revert to start a new file.`,
      };
    }
    if (resolved && input.modifiedAtMs === undefined) {
      return {
        saved: false,
        reloadDeferred: false,
        error: `${input.fileName} appeared in your agent directory since this page loaded. Revert to edit the file now on disk.`,
      };
    }
    if (resolved && resolved.modifiedAtMs !== input.modifiedAtMs) {
      return {
        saved: false,
        reloadDeferred: false,
        error: `${input.fileName} changed on disk since this page loaded. Revert to discard this edit and load the newer text.`,
      };
    }
    if (resolved && resolved.size > AGENT_INSTRUCTIONS_MAX_BYTES) {
      return {
        saved: false,
        reloadDeferred: false,
        error: `${input.fileName} is larger than ${formatMegabytes(
          AGENT_INSTRUCTIONS_MAX_BYTES,
        )}, which is too large to edit here. Open it in an editor instead.`,
      };
    }

    const path = resolved?.path ?? join(this.agentDir, DEFAULT_AGENT_INSTRUCTIONS_FILE_NAME);
    try {
      await writeTextFileAtomicQueued(path, input.contents);
    } catch (error) {
      return {
        saved: false,
        reloadDeferred: false,
        error: `Could not save ${input.fileName}: ${describeError(error)}`,
      };
    }
    return { saved: true, reloadDeferred: false, snapshot: await this.read() };
  }
}
