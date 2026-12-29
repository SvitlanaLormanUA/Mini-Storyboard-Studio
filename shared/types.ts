export interface Character {
  id: string;
  name: string;
  look: string;
  outfit: string;
}

export const FRAMINGS = ["wide", "medium", "close-up", "over-shoulder", "insert"] as const;
export type Framing = (typeof FRAMINGS)[number];

export interface Line {
  /** Id of a known character, or a name Anya typed for anyone else. */
  speaker: string;
  text: string;
}

/** What the LLM returns for one shot, once it has passed validation. */
export interface ShotDraft {
  n: number;
  duration: number;
  /** Where and when, e.g. "Rooftop restaurant, evening". */
  setting: string;
  framing: Framing;
  /** Ids of known characters visible in the frame. Extras live in `action`. */
  characters: string[];
  /** Only clothes that differ from the character's default outfit. */
  outfits: Record<string, string>;
  action: string;
  line: Line | null;
}

export type TakeStatus = "queued" | "generating" | "ready" | "failed";

export interface Take {
  id: string;
  status: TakeStatus;
  createdAt: number;
  startedAt: number | null;
  /** Frozen when generation starts, so edits made in the queue still count. */
  prompt: string | null;
  imageUrl: string | null;
  error: string | null;
}

export interface Shot extends ShotDraft {
  id: string;
  takes: Take[];
  /** The take Anya is looking at. */
  selectedTakeId: string | null;
  approvedTakeId: string | null;
}

export interface Issue {
  /** Shot number, or null when the whole answer is affected. */
  shot: number | null;
  /** For Anya. */
  message: string;
  /** For the LLM. */
  hint: string;
}

export type Breakdown =
  | { status: "running"; repair: number; issues: Issue[]; startedAt: number }
  | { status: "failed"; reason: "llm" | "validation"; message: string; issues: Issue[] }
  | { status: "done"; repairs: number; warnings: Issue[] };

export interface Scene {
  id: string;
  createdAt: number;
  title: string;
  text: string;
  breakdown: Breakdown;
  shots: Shot[];
}

/** Something that happened while the user may have been looking elsewhere. */
export type NotificationEvent =
  | { type: "breakdown-done"; shots: number; warnings: number }
  | { type: "breakdown-failed" }
  /** Nothing in the scene is being generated any more; counts of the takes since the last time. */
  | { type: "frames"; ready: number; failed: number }
  /** Somebody lets the user look at their scene. */
  | { type: "shared"; owner: string };

export type Notification = NotificationEvent & {
  id: string;
  createdAt: number;
  read: boolean;
  sceneId: string;
  /** Title of the scene, kept because access to it may be taken back. */
  title: string;
};

export interface LlmInfo {
  provider: string;
  model: string;
  ready: boolean;
  demo: boolean;
}

/** How often the server proves that the event stream is alive. */
export const HEARTBEAT_MS = 3000;
/** Sent instead of a state when nothing has changed. */
export const PING = "ping";

/** Close code of the event stream when the session is missing or over. */
export const SIGNED_OUT = 4401;

export const MIN_PASSWORD = 8;

export interface User {
  email: string;
  /** Opened the link from a letter or came from Google: the address is really theirs.
   *  Always true while the server can't send letters. */
  verified: boolean;
}

/** Everything the UI needs; pushed as a whole on every change. */
export interface AppState {
  user: User;
  llm: LlmInfo;
  /** The server can send letters. */
  mailReady: boolean;
  characters: Character[];
  scenes: Scene[];
  /** Emails with access to the user's scenes, by scene id. */
  people: Record<string, string[]>;
  /** Other people's scenes, only to look at. */
  shared: SharedScene[];
  /** The oldest first. */
  notifications: Notification[];
}

export interface SharedScene {
  scene: Scene;
  /** Email of the owner. */
  owner: string;
  /** The owner's characters who are in this scene. */
  characters: Character[];
}

/** Ways to sign in besides the password; known before anyone has signed in. */
export interface SignInOptions {
  google: boolean;
}

export interface ShotPatch {
  duration: number;
  action: string;
  outfits: Record<string, string>;
  line: Line | null;
}
