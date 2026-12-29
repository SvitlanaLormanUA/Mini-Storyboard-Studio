import type { Character, Scene, Shot, ShotPatch } from "./types.ts";

type SceneRef = { sceneId: string };
type ShotRef = SceneRef & { shotId: string };
type Empty = Record<string, never>;
type Credentials = { email: string; password: string };
/** sends = false: no mail server is set up, the letter is in the terminal. */
export type LetterResult = { sends: boolean };

/** Every action of the API: what it takes and which entity it returns. */
export interface Api {
  register: { params: Empty; body: Credentials; data: null };
  login: { params: Empty; body: Credentials; data: null };
  logout: { params: Empty; body: Empty; data: null };
  requestReset: { params: Empty; body: { email: string }; data: LetterResult };
  resetPassword: { params: Empty; body: { token: string; password: string }; data: null };
  sendVerification: { params: Empty; body: Empty; data: LetterResult };
  verifyEmail: { params: Empty; body: { token: string }; data: null };
  addCharacter: { params: Empty; body: Omit<Character, "id">; data: Character };
  removeCharacter: { params: { characterId: string }; body: Empty; data: Character };
  createScene: { params: Empty; body: { text: string }; data: Scene };
  retryBreakdown: { params: SceneRef; body: { text?: string | undefined }; data: Scene };
  generateMany: { params: SceneRef; body: { status: "idle" | "failed" }; data: Scene };
  editShot: { params: ShotRef; body: ShotPatch; data: Shot };
  generateTake: { params: ShotRef; body: Empty; data: Shot };
  selectTake: { params: ShotRef; body: { takeId: string }; data: Shot };
  approveTake: { params: ShotRef; body: { takeId: string }; data: Shot };
  removeApproval: { params: ShotRef; body: Empty; data: Shot };
}

export type Action = keyof Api;
/** Everything else works with the studio of the signed-in user. */
export const ACCOUNT_ACTIONS = [
  "register",
  "login",
  "logout",
  "requestReset",
  "resetPassword",
  "sendVerification",
  "verifyEmail",
] as const satisfies Action[];
export type AccountAction = (typeof ACCOUNT_ACTIONS)[number];

interface Route {
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
}

const SHOT = "/api/scenes/:sceneId/shots/:shotId";

/** The one list of addresses: the server registers it, the client calls it. */
export const ROUTES: Record<Action, Route> = {
  register: { method: "POST", path: "/api/users" },
  login: { method: "POST", path: "/api/session" },
  logout: { method: "DELETE", path: "/api/session" },
  requestReset: { method: "POST", path: "/api/password-reset" },
  resetPassword: { method: "PUT", path: "/api/password-reset" },
  sendVerification: { method: "POST", path: "/api/email-verification" },
  verifyEmail: { method: "PUT", path: "/api/email-verification" },
  addCharacter: { method: "POST", path: "/api/characters" },
  removeCharacter: { method: "DELETE", path: "/api/characters/:characterId" },
  createScene: { method: "POST", path: "/api/scenes" },
  retryBreakdown: { method: "POST", path: "/api/scenes/:sceneId/breakdown" },
  generateMany: { method: "POST", path: "/api/scenes/:sceneId/generate" },
  editShot: { method: "PATCH", path: SHOT },
  generateTake: { method: "POST", path: `${SHOT}/takes` },
  selectTake: { method: "PUT", path: `${SHOT}/selection` },
  approveTake: { method: "PUT", path: `${SHOT}/approval` },
  removeApproval: { method: "DELETE", path: `${SHOT}/approval` },
};

/** Every answer has one of these two shapes, whatever the action. */
export type ApiResult<T> = { data: T } | { error: { message: string } };
