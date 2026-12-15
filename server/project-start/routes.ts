import express from "express";
import { ZodError } from "zod";
import {
  ApproveBoardSchema,
  BoardIdSchema,
  ChangeStackSchema,
  DrawBoardsSchema,
  EditBoardSchema,
  FolderPathSchema,
  type ProjectStart,
  type ProjectStartView,
} from "../../shared/project-start-types";
import { assertSlug, InvalidRequestError, NotFoundError } from "../agentos/mutations/tasks";
import { recordActivity } from "../activity/ui-events";
import { findProject } from "../agentos/projects";
import { tasteReferencesFor } from "../taste/taste";
import { StackError } from "../tech-stacks/store";
import { buildChatPrompt } from "./brief";
import { createNewProject, importProject, inspectForImport, linkedFolder } from "./create";
import { listFolders } from "./folders";
import { StartError } from "./store";
import { approveBoard, changeStack, currentStart, drawBoards, editBoard, reopenBoards } from "./storyboards";

/** `/api/project-start` makes workspaces; `/api/projects/:slug/start` is one workspace's Start tab. Local only. */

const localJson: express.RequestHandler = (request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(request.hostname)) {
    response.status(403).json({ error: "Projects can only be started on this machine." });
    return;
  }
  if (request.method !== "GET" && !request.is("application/json")) {
    response.status(415).json({ error: "Send JSON." });
    return;
  }
  next();
};

function route(handler: (request: express.Request) => Promise<unknown>, status = 200) {
  return async (request: express.Request, response: express.Response) => {
    try {
      response.status(status).json(await handler(request));
    } catch (error) {
      if (error instanceof StartError || error instanceof StackError) response.status(error.status).json({ error: error.message });
      else if (error instanceof NotFoundError) response.status(404).json({ error: error.message });
      else if (error instanceof InvalidRequestError) response.status(400).json({ error: error.message });
      else if (error instanceof ZodError) response.status(400).json({ error: `${error.issues[0]?.path.join(" ") ?? ""}: ${error.issues[0]?.message ?? "not valid"}` });
      else {
        console.error("[project-start] request failed:", error);
        response.status(500).json({ error: "That could not be done." });
      }
    }
  };
}

async function created(result: { slug: string; warnings: string[] }, name: unknown) {
  await recordActivity({ type: "project.created", description: String(name), project: result.slug });
  return result;
}

export const projectStartRouter = express.Router();
projectStartRouter.use(localJson);
projectStartRouter.post("/new", route(async (request) => created(await createNewProject(request.body), request.body.name), 201));
projectStartRouter.get("/folders", route(() => listFolders()));
projectStartRouter.post("/inspect", route((request) => inspectForImport(FolderPathSchema.parse(request.body).path)));
projectStartRouter.post("/import", route(async (request) => created(await importProject(request.body), request.body.name), 201));

const slugOf = (request: express.Request) => assertSlug(String(request.params.slug));

async function view(slug: string, start?: ProjectStart): Promise<ProjectStartView> {
  const record = start ?? (await currentStart(slug));
  if (!record) return { start: null };
  const [project, folder, references] = await Promise.all([findProject(slug), linkedFolder(slug), tasteReferencesFor(slug)]);
  return { start: record, chatPrompt: buildChatPrompt(record, { name: project?.name ?? slug, folder, references: references.map((reference) => reference.path) }) };
}

export const workspaceStartRouter = express.Router({ mergeParams: true });
workspaceStartRouter.use(localJson);
workspaceStartRouter.get("/", route((request) => view(slugOf(request))));
workspaceStartRouter.post("/boards", route(async (request) => view(slugOf(request), (await drawBoards(slugOf(request), DrawBoardsSchema.parse(request.body))).start), 202));
workspaceStartRouter.put(
  "/boards/:boardId",
  route(async (request) => {
    const { version, board } = EditBoardSchema.parse(request.body);
    return view(slugOf(request), await editBoard(slugOf(request), BoardIdSchema.parse(request.params.boardId), version, board));
  }),
);
workspaceStartRouter.post("/approve", route(async (request) => view(slugOf(request), await approveBoard(slugOf(request), ApproveBoardSchema.parse(request.body).boardId))));
workspaceStartRouter.post("/reopen", route(async (request) => view(slugOf(request), await reopenBoards(slugOf(request)))));
workspaceStartRouter.post("/stack", route(async (request) => view(slugOf(request), await changeStack(slugOf(request), ChangeStackSchema.parse(request.body).stackId))));
