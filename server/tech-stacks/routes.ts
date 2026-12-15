import express from "express";
import { ZodError } from "zod";
import { StackInputSchema } from "../../shared/tech-stack-types";
import { currentLibrary, startSearch } from "./search";
import { addStack, editStack, makeDefault, removeStack, settleFound, StackError } from "./store";

/** `/api/tech-stacks`: the stack library. Local only. Every write answers with the whole library. */
export const techStacksRouter = express.Router();

techStacksRouter.use((request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(request.hostname)) {
    response.status(403).json({ error: "Tech stacks are only available on this machine." });
    return;
  }
  if (request.method !== "GET" && !request.is("application/json")) {
    response.status(415).json({ error: "Send JSON." });
    return;
  }
  next();
});

function route(handler: (request: express.Request) => Promise<unknown>) {
  return async (request: express.Request, response: express.Response) => {
    try {
      response.json(await handler(request));
    } catch (error) {
      if (error instanceof StackError) response.status(error.status).json({ error: error.message });
      else if (error instanceof ZodError) response.status(400).json({ error: `${error.issues[0]?.path.join(" ") ?? ""}: ${error.issues[0]?.message ?? "not valid"}` });
      else {
        console.error("[tech-stacks] request failed:", error);
        response.status(500).json({ error: "The tech stacks could not be changed." });
      }
    }
  };
}

const idOf = (request: express.Request) => String(request.params.id);

techStacksRouter.get("/", route(() => currentLibrary()));
techStacksRouter.post("/", route((request) => addStack(StackInputSchema.parse(request.body))));
techStacksRouter.post("/search", route(async () => (await startSearch()).library));
techStacksRouter.post("/found/:id/add", route((request) => settleFound(idOf(request), true)));
techStacksRouter.delete("/found/:id", route((request) => settleFound(idOf(request), false)));
techStacksRouter.put("/:id", route((request) => editStack(idOf(request), StackInputSchema.parse(request.body))));
techStacksRouter.post("/:id/default", route((request) => makeDefault(idOf(request))));
techStacksRouter.delete("/:id", route((request) => removeStack(idOf(request))));
