import {
  Calculator,
  ChevronRight,
  FilePen,
  FilePlus,
  FileText,
  Folder,
  Globe,
  ListChecks,
  LoaderCircle,
  type LucideIcon,
  Plug,
  Search,
  Terminal,
  Users,
} from "lucide-react";
import { useContext, useState } from "react";
import { loadStepDetail, type Step } from "./api.ts";
import { Character } from "./characters/Character.tsx";
import type { Mood } from "./characters/engine.ts";
import { Markdown } from "./Markdown.tsx";
import { BITTY, faceOf, hueStyle } from "./participants.ts";
import { parts, type RunNode } from "./thread.ts";
import { ThreadContext } from "./threadContext.ts";

/** Each tool's icon, by the title the service gives its calls. */
const ICONS: Record<string, LucideIcon> = {
  "Searched the web": Search,
  "Read a page": Globe,
  "Ran code": Terminal,
  "Edited a sandbox file": FilePen,
  "Looked at the files": Folder,
  "Read a file": FileText,
  "Wrote a file": FilePlus,
  "Edited a file": FilePen,
  Calculated: Calculator,
  "Updated the plan": ListChecks,
  "Handed off a task": Users,
};
/** Steps about one workspace file. Their summary is its path. */
const FILE_STEPS = new Set(["Read a file", "Wrote a file", "Edited a file"]);
/** More steps than this in a row are folded away. */
const FOLD_AFTER = 4;
/** How many of a working run's latest steps stay in view when the rest are folded. */
const LIVE_TAIL = 3;

const pretty = (value: unknown) =>
  typeof value === "string" ? value : JSON.stringify(value, null, 2);

function StepRow({ step, live }: { step: Step; live: boolean }) {
  const { openFile } = useContext(ThreadContext);
  const [detail, setDetail] = useState<{ input: unknown; output: string | null } | null>(null);
  const [open, setOpen] = useState(false);
  const Icon = ICONS[step.title] ?? Plug;
  const isFile = FILE_STEPS.has(step.title) && step.status === "done";
  // A step that never finished belongs to a run that was stopped.
  const running = step.status === "running" && live;

  async function toggle() {
    setOpen(!open);
    if (!open && !detail) setDetail(await loadStepDetail(step));
  }

  return (
    <li className="step" data-status={step.status}>
      <div className="step-row">
        <button
          type="button"
          className="step-toggle"
          aria-expanded={open}
          disabled={step.status === "running"}
          onClick={toggle}
        >
          {running ? <LoaderCircle size={14} className="spin" /> : <Icon size={14} />}
          <span className="step-title">{step.title}</span>
          <span className="step-summary">{step.summary}</span>
        </button>
        {isFile && (
          <button type="button" className="step-open" onClick={() => openFile(step.summary)}>
            Open
          </button>
        )}
      </div>
      {open && detail && (
        <div className="step-detail">
          {detail.input !== null && detail.input !== undefined && <pre>{pretty(detail.input)}</pre>}
          {detail.output && <pre>{detail.output}</pre>}
        </div>
      )}
    </li>
  );
}

/** Work Bitty handed to a teammate: who, what was asked, and what came back. */
function Handoff({ node }: { node: RunNode }) {
  const { agents } = useContext(ThreadContext);
  const face = faceOf(agents.find((agent) => agent.id === node.run.agent_id));
  // Open while the teammate works. Folded once the report is in, since the lead sums it up.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? node.live;
  const state = node.live
    ? "Working"
    : { completed: "Done", stopped: "Stopped", failed: "Couldn't finish" }[
        node.run.status as "completed" | "stopped" | "failed"
      ];

  return (
    <li className="handoff" style={hueStyle(face.hue)} data-open={open}>
      <button
        type="button"
        className="handoff-head"
        aria-expanded={open}
        onClick={() => setChosen(!open)}
      >
        <Character form={face.form} hue={face.hue} mood={moodOf(node)} size={32} />
        <span className="handoff-who">
          <b>{face.name}</b>
          <span className="handoff-task">{node.run.task}</span>
        </span>
        <span className="handoff-state" data-live={node.live}>
          {state}
        </span>
        <ChevronRight size={14} className="chevron" />
      </button>
      {open && (
        <div className="handoff-body">
          <RunBody node={node} />
        </div>
      )}
    </li>
  );
}

function Steps({ node, steps }: { node: RunNode; steps: Step[] }) {
  const plain = steps.filter((step) => !node.children.has(step.id));
  // A long list is folded. While the run works, its latest steps stay in view.
  const tail = node.live ? LIVE_TAIL : 0;
  const hidden = plain.length > FOLD_AFTER ? plain.slice(0, plain.length - tail) : [];
  const [unfolded, setUnfolded] = useState(false);
  const titles = [...new Set(hidden.map((step) => step.title.toLowerCase()))];

  return (
    <ul className="steps">
      {hidden.length > 0 && (
        <li className="step">
          <button
            type="button"
            className="step-toggle"
            aria-expanded={unfolded}
            onClick={() => setUnfolded(!unfolded)}
          >
            <ChevronRight size={14} className="chevron" />
            <span className="step-title">
              {hidden.length} {tail ? "earlier steps" : "steps"}
            </span>
            <span className="step-summary">{titles.join(", ")}</span>
          </button>
        </li>
      )}
      {steps.map((step) => {
        const child = node.children.get(step.id);
        if (child) return <Handoff key={step.id} node={child} />;
        return hidden.includes(step) && !unfolded ? null : (
          <StepRow key={step.id} step={step} live={node.live} />
        );
      })}
    </ul>
  );
}

function moodOf(node: RunNode): Mood {
  if (!node.live) return "idle";
  if (node.steps.some((step) => step.status === "running")) return "tool";
  const last = node.steps.at(-1);
  return node.body.trim().length > (last?.at ?? 0) ? "writing" : "thinking";
}

/** What a run wrote and did, in order. */
function RunBody({ node }: { node: RunNode }) {
  const pieces = parts(node.body, node.steps);
  const last = pieces.at(-1);
  const waiting = node.live && !node.steps.some((step) => step.status === "running");
  return (
    <>
      {pieces.map((piece, index) =>
        "steps" in piece ? (
          <Steps key={piece.steps[0]?.id} node={node} steps={piece.steps} />
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of a reply keep their order
          <Markdown key={index} text={piece.text} />
        ),
      )}
      {waiting && !(last && "text" in last) && <p className="thinking">Thinking</p>}
      {!node.live && (node.run.status === "queued" || node.run.status === "running") && (
        <p className="run-note">Waiting for its turn</p>
      )}
      {node.run.status === "stopped" && <p className="run-note">Stopped</p>}
      {node.run.status === "failed" && (
        <p className="run-note" role="alert">
          {node.run.error ?? "Something went wrong. Try that again."}
        </p>
      )}
    </>
  );
}

/** One reply in the thread: the character, its name, and what it wrote and did. */
export function RunView({ node }: { node: RunNode }) {
  const { agents } = useContext(ThreadContext);
  const { run } = node;
  const face = run.agent_id ? faceOf(agents.find((agent) => agent.id === run.agent_id)) : BITTY;
  return (
    <article className="run" style={hueStyle(face.hue)} data-live={node.live}>
      <Character form={face.form} hue={face.hue} mood={moodOf(node)} size={40} />
      <div className="run-main">
        <p className="run-name">
          {face.name}
          {run.trigger === "listen" && <span className="run-tag">noticed something</span>}
        </p>
        <RunBody node={node} />
      </div>
    </article>
  );
}
