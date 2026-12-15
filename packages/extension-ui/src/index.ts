import type { Facet } from "@earendil-works/chord";

export const DESKTOP_VIEW_REGISTER = "pi-gui:desktop-view:register";
export const DESKTOP_VIEW_DISCOVER = "pi-gui:desktop-view:discover";
export const DESKTOP_VIEW_UNREGISTER = "pi-gui:desktop-view:unregister";

/**
 * The key an extension writes into a tool result's `details` to describe how the desktop
 * draws that call. Terminal pi ignores it, so one extension may always write it.
 *
 * These declarations mirror `apps/desktop/contracts/tool-row-payload.ts`, which parses a
 * payload and decides what is shown. The renderer's copy is the authority; a desktop test
 * fails when the two drift apart.
 */
export const TOOL_ROW_DETAILS_KEY = "pi-gui.row";

export interface ToolRowField {
  readonly label: string;
  readonly value: string;
}

export interface ToolRowSection {
  readonly title?: string;
  readonly rows: readonly ToolRowField[];
}

export interface ToolRowCode {
  readonly language?: string;
  readonly text: string;
}

/**
 * The one-line summary, key/value sections, and an optional code block. It is display data
 * only: the app draws it with its own components, so a payload cannot inject markup,
 * styles or actions. App presentations for `bash`, `read`, MCP and the like win over it.
 */
export interface ToolRowPayload {
  readonly summary?: string;
  readonly sections: readonly ToolRowSection[];
  readonly code?: ToolRowCode;
}

/** Trusted, in-process declaration. Never serialize a backend factory to a browser. */
export interface DesktopViewDeclaration {
  readonly id: string;
  readonly title: string;
  readonly source: string;
  readonly frontend: string | URL;
  readonly backend: () => Facet;
}

export interface DesktopViewRegistrationEvent {
  readonly declaration: DesktopViewDeclaration;
  /** Acknowledges discovery only; asset validation and activation happen later. */
  readonly accept?: () => void;
}

/** Structural subset of the public Pi extension API; no runtime Pi import. */
export interface DesktopExtensionAPI {
  readonly events: {
    emit(channel: string, data: unknown): void;
    on(channel: string, handler: (data: unknown) => void): () => void;
  };
  on(event: "session_shutdown", handler: () => void): void;
}

export interface DesktopViewRegistration {
  /** Whether a desktop host acknowledged this declaration; false in terminal Pi. */
  readonly available: boolean;
  dispose(): void;
}

/** Registers and replays the same declaration without re-running its backend factory. */
export function registerDesktopView(
  pi: DesktopExtensionAPI,
  declaration: DesktopViewDeclaration,
): DesktopViewRegistration {
  if (!/^[a-z][a-z0-9._-]{0,63}$/.test(declaration.id)) {
    throw new TypeError("Desktop view ID must be a lowercase identifier of at most 64 characters");
  }
  if (!declaration.title.trim() || declaration.title.length > 120) {
    throw new TypeError("Desktop view title must contain 1 to 120 characters");
  }
  let available = false;
  let disposed = false;
  const publish = () => {
    if (disposed) return;
    pi.events.emit(DESKTOP_VIEW_REGISTER, {
      declaration,
      accept: () => {
        if (!disposed) available = true;
      },
    } satisfies DesktopViewRegistrationEvent);
  };
  const stopDiscovery = pi.events.on(DESKTOP_VIEW_DISCOVER, publish);
  const registration: DesktopViewRegistration = {
    get available() {
      return available;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      available = false;
      stopDiscovery();
      pi.events.emit(DESKTOP_VIEW_UNREGISTER, declaration);
    },
  };
  pi.on("session_shutdown", () => registration.dispose());
  publish();
  return registration;
}
