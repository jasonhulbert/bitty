import {
  ArrowLeft,
  Check,
  Circle,
  CircleDashed,
  Copy,
  Download,
  FileText,
  LoaderCircle,
  Minus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Markdown } from "./Markdown.tsx";
import { faceOf } from "./participants.ts";
import { type Agent, type PlanStep, supabase, type WorkFile } from "./supabase.ts";
import { ago, Orb } from "./ui.tsx";

export type FileSummary = Pick<WorkFile, "id" | "path" | "updated_at" | "agent_id">;

type Props = {
  tab: "plan" | "files";
  plan: PlanStep[];
  files: FileSummary[];
  agents: Agent[];
  /** The file being read, or null for the list. */
  openPath: string | null;
  /** Changes whenever a file is written, so an open file reloads. */
  filesVersion: number;
  onTab: (tab: "plan" | "files") => void;
  onOpenPath: (path: string | null) => void;
  onClose: () => void;
};

const STATUS = {
  pending: { icon: Circle, label: "To do" },
  active: { icon: LoaderCircle, label: "In progress" },
  done: { icon: Check, label: "Done" },
  skipped: { icon: Minus, label: "Skipped" },
};

function Plan({ plan, agents }: { plan: PlanStep[]; agents: Agent[] }) {
  if (!plan.length) {
    return (
      <div className="panel-empty">
        <CircleDashed size={20} />
        <p>No plan yet</p>
        <small>Bitty lays one out when the work has several parts.</small>
      </div>
    );
  }
  const done = plan.filter((step) => step.status === "done").length;
  return (
    <>
      <div className="plan-progress">
        <span className="meter">
          <span style={{ width: `${(done / plan.length) * 100}%` }} />
        </span>
        <small>
          {done} of {plan.length} done
        </small>
      </div>
      <ol className="plan">
        {plan.map((step) => {
          const { icon: Icon, label } =
            STATUS[step.status as keyof typeof STATUS] ?? STATUS.pending;
          const owner = agents.find((agent) => agent.id === step.agent_id);
          return (
            <li key={step.id} className="plan-step" data-status={step.status}>
              <Icon
                size={15}
                className={step.status === "active" ? "plan-icon spin" : "plan-icon"}
                aria-label={label}
              />
              <div>
                <p>{step.title}</p>
                {step.note && <small>{step.note}</small>}
                {owner && (
                  <span className="plan-owner">
                    <Orb hue={faceOf(owner).hue} /> {owner.name}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Files under the folder they are in. Files at the top level come first. */
function byFolder(files: FileSummary[]) {
  const folders = new Map<string, FileSummary[]>();
  for (const file of files) {
    const cut = file.path.lastIndexOf("/");
    const folder = cut === -1 ? "" : file.path.slice(0, cut);
    folders.set(folder, [...(folders.get(folder) ?? []), file]);
  }
  return [...folders].sort(([a], [b]) => a.localeCompare(b));
}

function Files({ files, onOpen }: { files: FileSummary[]; onOpen: (path: string) => void }) {
  if (!files.length) {
    return (
      <div className="panel-empty">
        <FileText size={20} />
        <p>No files yet</p>
        <small>Specs, code and reports your team writes are kept here.</small>
      </div>
    );
  }
  return (
    <div className="files">
      {byFolder(files).map(([folder, list]) => (
        <section key={folder}>
          {folder && <h3 className="files-folder">{folder}/</h3>}
          <ul>
            {list.map((file) => (
              <li key={file.id}>
                <button type="button" className="file-link" onClick={() => onOpen(file.path)}>
                  <FileText size={14} />
                  <span>{file.path.slice(folder ? folder.length + 1 : 0)}</span>
                  <small>{ago(file.updated_at)}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The longest run of backticks in the text, so a fence around it can be longer. */
const fenceFor = (text: string) =>
  "`".repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((run) => run.length + 1)));

function FileView({
  path,
  version,
  onBack,
}: {
  path: string;
  version: number;
  onBack: () => void;
}) {
  const [file, setFile] = useState<WorkFile | null | undefined>(undefined);
  const [copied, setCopied] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again when the file changes
  useEffect(() => {
    let current = true;
    supabase
      .from("files")
      .select()
      .eq("path", path)
      .maybeSingle()
      .then(({ data }) => current && setFile(data));
    return () => {
      current = false;
    };
  }, [path, version]);

  const name = path.slice(path.lastIndexOf("/") + 1);
  const kind = name.includes(".") ? (name.split(".").pop() ?? "") : "";
  const isProse = kind === "md" || kind === "markdown";

  async function copy() {
    await navigator.clipboard.writeText(file?.content ?? "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  function download() {
    const url = URL.createObjectURL(new Blob([file?.content ?? ""], { type: "text/plain" }));
    const link = Object.assign(document.createElement("a"), { href: url, download: name });
    link.click();
    URL.revokeObjectURL(url);
  }

  async function remove() {
    if (!file) return;
    await supabase.from("files").delete().eq("id", file.id);
    onBack();
  }

  return (
    <div className="file-view">
      <div className="file-bar">
        <button type="button" className="icon-button" aria-label="Back to files" onClick={onBack}>
          <ArrowLeft size={15} />
        </button>
        <span className="file-path" title={path}>
          {path}
        </span>
        <button type="button" className="icon-button" title="Copy" aria-label="Copy" onClick={copy}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
        </button>
        <button
          type="button"
          className="icon-button"
          title="Download"
          aria-label="Download"
          onClick={download}
        >
          <Download size={15} />
        </button>
        <button
          type="button"
          className="icon-button"
          title="Delete"
          aria-label="Delete"
          onClick={remove}
        >
          <Trash2 size={15} />
        </button>
      </div>
      <div className="file-body" data-prose={isProse}>
        {file === null && <p className="panel-note">This file is gone.</p>}
        {file &&
          (isProse ? (
            <Markdown text={file.content} />
          ) : (
            <Markdown
              text={`${fenceFor(file.content)}${kind}\n${file.content}\n${fenceFor(file.content)}`}
            />
          ))}
      </div>
    </div>
  );
}

/** The panel beside the chat: the plan, and the files the team has written. */
export function WorkPanel(props: Props) {
  const { tab, plan, files, agents, openPath } = props;
  return (
    <aside className="panel" aria-label="Work">
      <header className="bar">
        <div className="tabs" role="tablist">
          {(["plan", "files"] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="tab"
              className="tab"
              aria-selected={tab === option}
              onClick={() => props.onTab(option)}
            >
              {option === "plan" ? "Plan" : "Files"}
              {option === "files" && files.length > 0 && <small>{files.length}</small>}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="Close panel"
          onClick={props.onClose}
        >
          <X size={16} />
        </button>
      </header>
      <div className="panel-body">
        {tab === "plan" && <Plan plan={plan} agents={agents} />}
        {tab === "files" && !openPath && <Files files={files} onOpen={props.onOpenPath} />}
        {tab === "files" && openPath && (
          <FileView
            path={openPath}
            version={props.filesVersion}
            onBack={() => props.onOpenPath(null)}
          />
        )}
      </div>
    </aside>
  );
}
