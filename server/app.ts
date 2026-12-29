import websocket from "@fastify/websocket";
import { fromNodeHeaders } from "better-auth/node";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import { ROUTES, type Action, type Api } from "../shared/api.ts";
import type { AppState, LlmInfo } from "../shared/types.ts";
import { HEARTBEAT_MS, PING, SIGNED_OUT } from "../shared/types.ts";
import { headersWithIp, type Auth } from "./auth.ts";
import { UserError } from "./errors.ts";
import type { Studio } from "./studio.ts";
import type { Workspaces } from "./workspaces.ts";

const text = z.string().trim().min(1).max(20_000);
const takeBody = z.object({ takeId: z.string() });
const noBody = z.object({});
const shortText = z.string().trim().min(1).max(200);

type Handlers = {
  [A in Action]: {
    body: z.ZodType<Api[A]["body"]>;
    run: (params: Api[A]["params"], body: Api[A]["body"]) => Api[A]["data"];
  };
};

/** Shape of the body and the studio method for every action in the contract. */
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

export function createApp({ auth, workspaces, llmInfo }: Deps) {
  // The Vite proxy runs on this computer and passes on the visitor's address.
  const app = Fastify({ trustProxy: "127.0.0.1" });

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

  const sessionOf = (request: FastifyRequest) =>
    auth.api.getSession({ headers: fromNodeHeaders(request.headers) });

  /** Sign-up, sign-in, sign-out and password reset. Answers in the shape of Better Auth. */
  app.route({
    method: ["GET", "POST"],
    url: "/api/auth/*",
    handler: async (request, reply) => {
      const response = await auth.handler(
        new Request(new URL(request.url, `http://${request.headers.host}`), {
          method: request.method,
          headers: headersWithIp(request),
          ...(request.body ? { body: JSON.stringify(request.body) } : {}),
        }),
      );
      reply.status(response.status);
      response.headers.forEach((value, name) => {
        if (name !== "set-cookie") reply.header(name, value);
      });
      reply.header("set-cookie", response.headers.getSetCookie());
      return reply.send(await response.text());
    },
  });

  /**
   * Live state of one user: the full snapshot on connect and after every change. A WebSocket
   * and not SSE, because a browser allows only 6 HTTP connections per site: with SSE six open
   * tabs took them all and every action hung.
   */
  app.register(websocket);
  app.register(async (scope) => {
    scope.get("/api/events", { websocket: true }, async (socket, request) => {
      const session = await sessionOf(request);
      // Closed after opening: a refused connection looks like a dead server to a browser.
      if (!session) return socket.close(SIGNED_OUT);
      // The visitor may have left while the session was being checked.
      if (socket.readyState !== socket.OPEN) return;

      const { store } = workspaces.get(session.user.id);
      const user = { email: session.user.email };
      const send = () => {
        const { characters, scenes } = store;
        const state: AppState = { user, llm: llmInfo(), characters, scenes };
        socket.send(JSON.stringify(state));
      };
      send();
      const unsubscribe = store.subscribe(send);
      // Checked again each time: a sign-out or a new password ends the session in every tab.
      const heartbeat = setInterval(async () => {
        const active = await sessionOf(request).catch(() => session);
        if (active) socket.send(PING);
        else socket.close(SIGNED_OUT);
      }, HEARTBEAT_MS);
      socket.on("close", () => {
        clearInterval(heartbeat);
        unsubscribe();
      });
    });
  });

  const register = <A extends Action>(action: A) => {
    const { method, path } = ROUTES[action];
    app.route({
      method,
      url: path,
      handler: async (request) => {
        const session = await sessionOf(request);
        if (!session) throw new UserError(401, "Сеанс завершено. Увійдіть ще раз.");
        const { body, run } = createHandlers(workspaces.get(session.user.id).studio)[action];
        return { data: run(request.params as Api[A]["params"], body.parse(request.body ?? {})) };
      },
    });
  };
  for (const action of Object.keys(ROUTES) as Action[]) register(action);

  return app;
}
