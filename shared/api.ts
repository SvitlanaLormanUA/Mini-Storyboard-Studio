import type { Character, Notification, Scene, Shot, ShotPatch } from "./types.ts";

type SceneRef = { sceneId: string };
type ShotRef = SceneRef & { shotId: string };
type Empty = Record<string, never>;

/** Every action of a signed-in user (accounts are under /api/auth): what it takes and which entity it returns. */
export interface Api {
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
  /** Of one scene, or all of them. */
  readNotifications: {
    params: Empty;
    body: { sceneId?: string | undefined };
    data: Notification[];
  };
  /** Both return the emails that have access now. */
  shareScene: { params: SceneRef; body: { email: string }; data: string[] };
  unshareScene: { params: SceneRef & { email: string }; body: Empty; data: string[] };
}

export type Action = keyof Api;

interface Route {
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
}

const SHOT = "/api/scenes/:sceneId/shots/:shotId";

/** The one list of addresses: the server registers it, the client calls it. */
export const ROUTES: Record<Action, Route> = {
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
  readNotifications: { method: "POST", path: "/api/notifications/read" },
  shareScene: { method: "POST", path: "/api/scenes/:sceneId/people" },
  unshareScene: { method: "DELETE", path: "/api/scenes/:sceneId/people/:email" },
};

/** Every answer has one of these two shapes, whatever the action. */
export type ApiResult<T> = { data: T } | { error: { message: string } };
