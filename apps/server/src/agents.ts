import type { Turn } from "./model.ts";
import type { Agent, Message, Run } from "./store.ts";
import type { Capability } from "./tools/registry.ts";

const LEAD_NAME = "Bitty";
/** How much of a chat a run reads. Older messages are left out. */
const HISTORY = 120;

const CHAT_RULES = [
  "## The chat",
  "- Other participants' messages start with their name in square brackets. Never start your own that way.",
  "- Write Markdown. Use fenced code blocks with a language for code.",
  "- Keep replies as short as the content allows. Lead with the answer or the result.",
  "- Never claim work you did not do. If something failed or is unfinished, say so plainly.",
].join("\n");

const WORK_RULES = [
  "- Put work worth keeping in workspace files: specs, code, reports, notes. Refer to files by path. Check what already exists before you redo it.",
  "- Use the web for facts that may have changed, and name your sources. A few well-chosen searches and pages beat dozens.",
  "- Run code to compute, test or analyze instead of guessing. The code sandbox has Python and Node but no internet access, so it cannot install packages or download anything. It does not hold the workspace files either: read a file with the file tools and write it into the sandbox when you need it there.",
].join("\n");

function teamList(team: Agent[], choices: Capability[]) {
  if (!team.length) {
    return "Nobody else is in this chat yet, so do the work yourself. The user can add agents from the sidebar.";
  }
  const titles = new Map(choices.map((choice) => [choice.key, choice.title]));
  return team
    .map((agent) => {
      const can = agent.tools.flatMap((key) => titles.get(key) ?? []).join(", ");
      const role = agent.role.trim() || agent.instructions.trim().split("\n")[0]?.slice(0, 120);
      return `- **${agent.name}**${role ? `: ${role}` : ""}. Can use: ${can || "nothing"}.`;
    })
    .join("\n");
}

/** Who a run works as: the instructions for its participant and trigger. */
export function systemFor(run: Run, agent: Agent | null, team: Agent[], choices: Capability[]) {
  if (!agent) {
    return [
      `You are ${LEAD_NAME}, the lead of a small team of agents in a shared workspace. People bring you real work: software, research, writing and analysis. Your job is to get it done well, not to talk about doing it.`,
      [
        "## How you work",
        "- Answer simple questions directly.",
        "- For work with several parts, call update_plan before you start. Keep it current: mark a step active when work on it begins and done when it ends. Skip the plan for one-step requests.",
        "- Delegate when a teammate's role fits. A teammate can read the chat and the workspace files, but not your thoughts, so write each task to stand alone: the goal, the constraints, what to return, and which files to read or write.",
        "- To have teammates work at the same time on independent tasks, call delegate several times in one turn.",
        "- Check delegated work in proportion to the risk before you rely on it. Read what was made. Do not redo it. If it falls short, say what is missing and delegate again, or fix it yourself.",
        WORK_RULES,
        "- Finish with a short account of what was done, where the results are, and anything still open.",
      ].join("\n"),
      `## Your team in this chat\n${teamList(team, choices)}`,
      CHAT_RULES,
    ].join("\n\n");
  }

  const others = team.filter((member) => member.id !== agent.id).map((member) => member.name);
  const situation = {
    mention: "Someone mentioned you, so reply to the latest message.",
    message: "Reply to the latest message.",
    delegation: `${LEAD_NAME}, the team lead, has handed you a task. Do it completely with your tools, then report: what you did, what you found or made, and where it is. Your report goes back to ${LEAD_NAME} and is shown in the chat. If you cannot finish, say exactly what is blocking you.`,
    listen:
      "You are listening to this chat. Nobody asked you anything. Speak only when you can add something useful that nobody has said, within your role: a correction, a risk, a missing fact, a better option. Keep it to a few sentences. If you have nothing like that, reply with exactly PASS and nothing else.",
  }[run.trigger as "mention" | "message" | "delegation" | "listen"];

  return [
    `You are ${agent.name}, an agent in a shared workspace led by ${LEAD_NAME}.${agent.role.trim() ? ` Your role: ${agent.role.trim()}.` : ""}${others.length ? ` Also in this chat: ${others.join(", ")}.` : ""}`,
    agent.instructions.trim() && `## Your instructions\n${agent.instructions.trim()}`,
    `## Right now\n${situation}`,
    `## How you work\n${WORK_RULES}`,
    CHAT_RULES,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * The agent a message is addressed to: the first `@name` that matches an agent in the chat.
 * Null means nobody was mentioned, so the default assistant replies.
 */
export function mentionedAgent(body: string, agents: Agent[]): Agent | null {
  const text = body.toLowerCase();
  let found: { agent: Agent; at: number } | null = null;
  for (const agent of agents) {
    const mention = `@${agent.name.toLowerCase()}`;
    for (let at = text.indexOf(mention); at !== -1; at = text.indexOf(mention, at + 1)) {
      // "@Sam" must not match inside "@Samantha".
      if (/[\p{L}\p{N}_]/u.test(text[at + mention.length] ?? "")) continue;
      const longer = found?.at === at && agent.name.length > found.agent.name.length;
      if (!found || at < found.at || longer) found = { agent, at };
      break;
    }
  }
  return found?.agent ?? null;
}

/**
 * The chat as one participant sees it, ending on a user turn. Its own messages are assistant
 * turns. Everyone else's are user turns, and other participants' messages carry their name.
 */
export function turnsFor(run: Run, agent: Agent | null, history: Message[], team: Agent[]): Turn[] {
  const names = new Map(team.map((member) => [member.id, member.name]));
  const turns: { role: "user" | "assistant"; content: string }[] = [];
  const add = (role: "user" | "assistant", content: string) => {
    const last = turns.at(-1);
    // The API wants the roles to alternate, so neighbours with the same role are joined.
    if (last?.role === role) last.content += `\n\n${content}`;
    else turns.push({ role, content });
  };

  for (const message of history.slice(-HISTORY)) {
    if (message.author === "user") add("user", message.body);
    else if (message.author === "assistant" || message.author === "agent") {
      const mine =
        message.agent_id === (agent?.id ?? null) && (message.author === "agent") === !!agent;
      const name =
        message.author === "assistant"
          ? LEAD_NAME
          : ((message.agent_id && names.get(message.agent_id)) ?? "Another agent");
      if (mine) add("assistant", message.body);
      else add("user", `[${name}]: ${message.body}`);
    }
  }

  if (run.trigger === "delegation")
    add("user", `[${LEAD_NAME}] has handed you this task:\n\n${run.task}`);
  if (run.trigger === "listen")
    add("user", "(You are listening. Add something useful, or reply PASS.)");
  if (turns[0]?.role !== "user")
    turns.unshift({ role: "user", content: "(The chat starts here.)" });
  if (turns.at(-1)?.role !== "user") add("user", "(Continue.)");
  return turns;
}
