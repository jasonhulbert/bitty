import { z } from "zod";
import { defineTool, type ToolContext } from "./registry.ts";

const MAX_FILE = 400_000;
const PATH = /^(?!\/)(?!.*(\/\/|\.\.))[^\p{Cc}]{1,200}(?<!\/)$/u;

const path = z
  .string()
  .max(200)
  .refine((value) => PATH.test(value), {
    message: "Use a relative path such as notes/plan.md, with no leading slash and no '..'.",
  })
  .describe("The file's path in the workspace, such as specs/api.md or src/server.ts");

const lines = (text: string) => text.split("\n").length;

async function existing(context: ToolContext, at: string) {
  const file = await context.store.readFile(context.run.workspace_id, at);
  if (!file) throw new Error(`There is no file at ${at}. Call list_files to see what exists.`);
  return file;
}

async function save(context: ToolContext, at: string, content: string) {
  if (content.length > MAX_FILE) throw new Error("That is too large for one file. Split it up.");
  const { store, hub, run, agent } = context;
  await store.writeFile(run.workspace_id, at, content, agent?.id ?? null);
  hub.emit(run.workspace_id, { type: "files" });
}

const listFiles = defineTool({
  name: "list_files",
  title: "Looked at the files",
  capability: "files",
  description:
    "List every file in the workspace with the time it last changed. Files are shared by everyone in the workspace and last across chats. Check here before you start work that may already exist.",
  input: z.object({}),
  async run(_input, { store, run }) {
    const files = await store.listFiles(run.workspace_id);
    if (!files.length) return "The workspace has no files yet.";
    return files.map((file) => `${file.path}  (changed ${file.updated_at})`).join("\n");
  },
  summarize: (_input, output) =>
    output === undefined || output.startsWith("The workspace") ? "" : `${lines(output)} files`,
});

const readFile = defineTool({
  name: "read_file",
  title: "Read a file",
  capability: "files",
  description: "Read one workspace file in full.",
  input: z.object({ path }),
  run: async ({ path }, context) => (await existing(context, path)).content || "(empty file)",
  summarize: ({ path }) => path,
});

const writeFile = defineTool({
  name: "write_file",
  title: "Wrote a file",
  capability: "files",
  description:
    "Create a workspace file, or replace one completely. Use this for anything worth keeping: specs, code, reports, notes. For a small change to an existing file, use edit_file instead.",
  input: z.object({ path, content: z.string().describe("The whole content of the file") }),
  async run({ path, content }, context) {
    await save(context, path, content);
    return `Saved ${path} (${lines(content)} lines).`;
  },
  summarize: ({ path }) => path,
});

const editFile = defineTool({
  name: "edit_file",
  title: "Edited a file",
  capability: "files",
  description:
    "Replace one piece of text in a workspace file. `old_text` must match the file exactly and appear only once, so include enough surrounding text to make it unique.",
  input: z.object({
    path,
    old_text: z.string().min(1).describe("The exact text to replace"),
    new_text: z.string().describe("The text to put in its place"),
  }),
  async run({ path, old_text, new_text }, context) {
    const { content } = await existing(context, path);
    const count = content.split(old_text).length - 1;
    if (count === 0) throw new Error("`old_text` is not in the file. Read the file and try again.");
    if (count > 1) {
      throw new Error(`\`old_text\` appears ${count} times. Include more text around it.`);
    }
    await save(
      context,
      path,
      content.replace(old_text, () => new_text),
    );
    return `Edited ${path}.`;
  },
  summarize: ({ path }) => path,
});

export const fileTools = [listFiles, readFile, writeFile, editFile];
