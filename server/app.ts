import websocket from "@fastify/websocket";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import {
  ACCOUNT_ACTIONS,
  ROUTES,
  type AccountAction,
  type Action,
  type Api,
} from "../shared/api.ts";
import type { AppState, LlmInfo } from "../shared/types.ts";
import { HEARTBEAT_MS, PING, SIGNED_OUT } from "../shared/types.ts";
import { SESSION_MS, type Auth, type Session } from "./auth.ts";
import { UserError } from "./errors.ts";
import type { Studio } from "./studio.ts";
import type { Workspaces } from "./workspaces.ts";

const text = z.string().trim().min(1).max(20_000);
const takeBody = z.object({ takeId: z.string() });
const noBody = z.object({});
const shortText = z.string().trim().min(1).max(200);
const credentials = z.object({ email: z.string().max(254), password: z.string().max(200) });

const linkBody = z.object({ token: z.string().max(100) });

type StudioAction = Exclude<Action, AccountAction>;

type Handlers = {
  [A in StudioAction]: {
    body: z.ZodType<Api[A]["body"]>;
    run: (params: Api[A]["params"], body: Api[A]["body"]) => Api[A]["data"];
  };
};

/** Shape of the body and the studio method for every action of a signed-in user. */
function createHandlers(studio: Studio): Handlers {
  return {
    addCharacter: {
      body: z.object({ name: shortText.max(40), look: shortText, outfit: shortText }),
      run: (_, body) => studio.addCharacter(body),
    },
    removeCharacter: {
      body: noBody,
      run: ({ characterId }) => studio.removeCharacter(characterId),
    },
    createScene: {
      body: z.object({ text }),
      run: (_, body) => studio.createScene(body.text),
    },
    retryBreakdown: {
      body: z.object({ text: text.optional() }),
      run: ({ sceneId }, body) => studio.retryBreakdown(sceneId, body.text),
    },
    generateMany: {
      body: z.object({ status: z.enum(["idle", "failed"]) }),
      run: ({ sceneId }, { status }) => studio.generateMany(sceneId, status),
    },
    editShot: {
      body: z.object({
        duration: z.number(),
        action: z.string().trim().min(1),
        outfits: z.record(z.string(), z.string().trim().min(1)),
        line: z
          .object({ speaker: z.string().trim().min(1).max(40), text: z.string().trim() })
          .nullable(),
      }),
      run: ({ sceneId, shotId }, patch) => studio.editShot(sceneId, shotId, patch),
    },
    generateTake: {
      body: noBody,
      run: ({ sceneId, shotId }) => studio.generateTake(sceneId, shotId),
    },
    selectTake: {
      body: takeBody,
      run: ({ sceneId, shotId }, { takeId }) => studio.selectTake(sceneId, shotId, takeId),
    },
    approveTake: {
      body: takeBody,
      run: ({ sceneId, shotId }, { takeId }) => studio.approveTake(sceneId, shotId, takeId),
    },
    removeApproval: {
      body: noBody,
      run: ({ sceneId, shotId }) => studio.removeApproval(sceneId, shotId),
    },
  };
}

interface Deps {
  auth: Auth;
  workspaces: Workspaces;
  llmInfo: () => LlmInfo;
}

const tokenOf = (request: FastifyRequest) =>
  request.headers.cookie?.match(/(?:^|;\s*)session=([\w-]+)/)?.[1];

function setCookie(request: FastifyRequest, reply: FastifyReply, token: string, maxAge: number) {
  // HttpOnly: scripts on the page can't read it. Lax: other sites can't act with it.
  const secure = request.headers.origin?.startsWith("https:") ? "; Secure" : "";
  void reply.header(
    "Set-Cookie",
    `session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`,
  );
}

export function createApp({ auth, workspaces, llmInfo }: Deps) {
  const app = Fastify();
  /** Open event streams by session, to end them all when the user signs out. */
  const streams = new Map<string, Set<{ close: (code: number) => void }>>();

  const fail = (reply: FastifyReply, status: number, message: string) =>
    reply.status(status).send({ error: { message } });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof UserError) return fail(reply, error.status, error.message);
    if (error instanceof ZodError) {
      return fail(reply, 400, "Заповніть усі поля і спробуйте ще раз.");
    }
    // Fastify's own refusals: broken JSON, a body that is too large.
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status < 500) return fail(reply, status, "Сервер не зрозумів запит.");
    console.error(error);
    return fail(reply, 500, "Щось зламалось на сервері.");
  });
  app.setNotFoundHandler((_request, reply) => fail(reply, 404, "Такої адреси в API немає."));

  // Browsers let any site send requests to localhost, so check who is asking.
  app.addHook("onRequest", async ({ headers }, reply) => {
    if (headers.origin && URL.parse(headers.origin)?.host !== headers.host) {
      return fail(reply, 403, "Доступ з іншого сайту заборонено.");
    }
  });

  /**
   * Live state of one user: the full snapshot on connect and after every change. A WebSocket
   * and not SSE, because a browser allows only 6 HTTP connections per site: with SSE six open
   * tabs took them all and every action hung.
   */
  app.register(websocket);
  app.register(async (scope) => {
    scope.get("/api/events", { websocket: true }, (socket, request) => {
      const session = auth.session(tokenOf(request));
      // Closed after opening: a refused connection looks like a dead server to a browser.
      if (!session) return socket.close(SIGNED_OUT);

      const { store } = workspaces.get(session.user.id);
      const send = () => {
        const { characters, scenes } = store;
        const user = auth.user(session.user.id);
        const state: AppState = { user, llm: llmInfo(), characters, scenes };
        socket.send(JSON.stringify(state));
      };
      send();
      const unsubscribe = store.subscribe(send);
      const heartbeat = setInterval(() => {
        if (session.expiresAt <= Date.now()) socket.close(SIGNED_OUT);
        else socket.send(PING);
      }, HEARTBEAT_MS);
      const tabs = streams.get(session.key) ?? new Set();
      streams.set(session.key, tabs.add(socket));
      socket.on("close", () => {
        clearInterval(heartbeat);
        unsubscribe();
        tabs.delete(socket);
        if (tabs.size === 0) streams.delete(session.key);
      });
    });
  });

  const requireSession = (request: FastifyRequest): Session => {
    const session = auth.session(tokenOf(request));
    if (!session) throw new UserError(401, "Сеанс завершено. Увійдіть ще раз.");
    return session;
  };

  const closeStreams = (key: string) => {
    for (const tab of streams.get(key) ?? []) tab.close(SIGNED_OUT);
  };
  const account = <A extends AccountAction>(
    action: A,
    run: (request: FastifyRequest, reply: FastifyReply) => Api[A]["data"] | Promise<Api[A]["data"]>,
  ) => {
    const { method, path } = ROUTES[action];
    app.route({
      method,
      url: path,
      handler: async (request, reply) => ({ data: await run(request, reply) }),
    });
  };

  for (const action of ["register", "login"] as const) {
    account(action, async (request, reply) => {
      const token = await auth[action](credentials.parse(request.body));
      setCookie(request, reply, token, SESSION_MS / 1000);
      return null;
    });
  }
  account("logout", (request, reply) => {
    const session = requireSession(request);
    auth.logout(session);
    closeStreams(session.key);
    setCookie(request, reply, "", 0);
    return null;
  });
  account("requestReset", (request) =>
    auth.requestReset(credentials.pick({ email: true }).parse(request.body)),
  );
  account("resetPassword", async (request, reply) => {
    const body = credentials.pick({ password: true }).extend(linkBody.shape).parse(request.body);
    const { token, ended } = await auth.resetPassword(body);
    ended.forEach(closeStreams);
    setCookie(request, reply, token, SESSION_MS / 1000);
    return null;
  });
  account("sendVerification", (request) => auth.sendVerification(requireSession(request)));
  account("verifyEmail", (request) => {
    const userId = auth.verifyEmail(linkBody.parse(request.body));
    // Other tabs still ask to confirm.
    workspaces.get(userId).store.notify();
    return null;
  });

  const register = <A extends StudioAction>(action: A) => {
    const { method, path } = ROUTES[action];
    app.route({
      method,
      url: path,
      handler: (request) => {
        const { studio } = workspaces.get(requireSession(request).user.id);
        const { body, run } = createHandlers(studio)[action];
        return { data: run(request.params as Api[A]["params"], body.parse(request.body ?? {})) };
      },
    });
  };
  const isStudioAction = (action: string): action is StudioAction =>
    !(ACCOUNT_ACTIONS as readonly string[]).includes(action);
  for (const action of Object.keys(ROUTES)) if (isStudioAction(action)) register(action);

  return app;
}
