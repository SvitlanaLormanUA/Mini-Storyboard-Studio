import websocket from "@fastify/websocket";
import Fastify, { type FastifyReply } from "fastify";
import { z, ZodError } from "zod";
import { ROUTES, type Action, type Api } from "../shared/api.ts";
import type { AppState, LlmInfo } from "../shared/types.ts";
import { HEARTBEAT_MS, PING } from "../shared/types.ts";
import { UserError } from "./errors.ts";
import type { Store } from "./store.ts";
import type { Studio } from "./studio.ts";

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
    readNotifications: {
      body: z.object({ sceneId: z.string().optional() }),
      run: (_, { sceneId }) => studio.readNotifications(sceneId),
    },
  };
}

interface Deps {
  studio: Studio;
  store: Store;
  llmInfo: () => LlmInfo;
}

export function createApp({ studio, store, llmInfo }: Deps) {
  const app = Fastify();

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
   * Live state: the full snapshot on connect and after every change. A WebSocket and not
   * SSE, because a browser allows only 6 HTTP connections per site: with SSE six open
   * tabs took them all and every action hung.
   */
  app.register(websocket);
  app.register(async (scope) => {
    scope.get("/api/events", { websocket: true }, (socket) => {
      const send = () => {
        const { characters, scenes, notifications } = store;
        const state: AppState = { llm: llmInfo(), characters, scenes, notifications };
        socket.send(JSON.stringify(state));
      };
      send();
      const unsubscribe = store.subscribe(send);
      const heartbeat = setInterval(() => socket.send(PING), HEARTBEAT_MS);
      socket.on("close", () => {
        clearInterval(heartbeat);
        unsubscribe();
      });
    });
  });

  const handlers = createHandlers(studio);
  const register = <A extends Action>(action: A) => {
    const { method, path } = ROUTES[action];
    const { body, run } = handlers[action];
    app.route({
      method,
      url: path,
      handler: (request) => ({
        data: run(request.params as Api[A]["params"], body.parse(request.body ?? {})),
      }),
    });
  };
  for (const action of Object.keys(ROUTES) as Action[]) register(action);

  return app;
}
