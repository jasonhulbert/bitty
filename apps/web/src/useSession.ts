import { useCallback, useEffect, useMemo, useReducer } from "react";
import { type HubEvent, loadSteps } from "./api.ts";
import { liveRuns, onEvent, reduce } from "./live.ts";
import { type Message, supabase } from "./supabase.ts";
import { buildThread, type ThreadData } from "./thread.ts";

type Action =
  | { type: "open"; live: ThreadData["live"] }
  | { type: "loaded"; data: Omit<ThreadData, "live"> }
  | { type: "event"; event: HubEvent };

/** Joins two lists, keeping the later one of each id. */
const byId = <T extends { id: string }>(a: T[], b: T[]) => [
  ...new Map([...a, ...b].map((item) => [item.id, item])).values(),
];

const EMPTY: ThreadData = { messages: [], runs: [], steps: [], live: {} };

function reducer(state: ThreadData, action: Action): ThreadData {
  if (action.type === "open") return { ...EMPTY, live: action.live };
  if (action.type === "loaded") {
    // Things can arrive while the chat loads, so keep what is already here.
    return {
      messages: byId(action.data.messages, state.messages),
      runs: byId(action.data.runs, state.runs),
      steps: byId(action.data.steps, state.steps),
      live: state.live,
    };
  }
  const { event } = action;
  const live = reduce(state.live, event);
  if (event.type === "message") {
    return { ...state, messages: byId(state.messages, [event.message]) };
  }
  if (event.type === "run.finished") {
    // The saved reply replaces the live one in the same update, so nothing flickers.
    return {
      messages: event.message ? byId(state.messages, [event.message]) : state.messages,
      runs: byId(state.runs, [event.run]),
      steps: byId(state.steps, event.steps),
      live,
    };
  }
  return { ...state, live };
}

const inSession = (runs: ThreadData["live"], sessionId: string) =>
  Object.fromEntries(Object.entries(runs).filter(([, view]) => view.run.session_id === sessionId));

/** One chat's thread, kept current while it is open. */
export function useSession(sessionId: string | null) {
  const [data, dispatch] = useReducer(reducer, EMPTY);

  useEffect(() => {
    dispatch({ type: "open", live: sessionId ? inSession(liveRuns(), sessionId) : {} });
    if (!sessionId) return;
    let current = true;

    async function load(id: string) {
      const [messages, runs, steps] = await Promise.all([
        supabase.from("messages").select().eq("session_id", id).order("created_at"),
        supabase.from("runs").select().eq("session_id", id).order("created_at"),
        loadSteps(id),
      ]);
      if (!current) return;
      dispatch({
        type: "loaded",
        data: { messages: messages.data ?? [], runs: runs.data ?? [], steps },
      });
    }
    load(sessionId);

    const stop = onEvent((event) => {
      if (event.type === "snapshot") {
        // The connection came back. Take the runs in progress and read what was missed.
        const runs = event.runs.filter((view) => view.run.session_id === sessionId);
        dispatch({ type: "event", event: { type: "snapshot", runs } });
        load(sessionId);
      } else if ("sessionId" in event && event.sessionId === sessionId) {
        dispatch({ type: "event", event });
      }
    });
    return () => {
      current = false;
      stop();
    };
  }, [sessionId]);

  /** Shows a message the service has just accepted, without waiting to hear it back. */
  const add = useCallback(
    (message: Message) =>
      dispatch({
        type: "event",
        event: { type: "message", sessionId: message.session_id, message },
      }),
    [],
  );

  const thread = useMemo(() => buildThread(data), [data]);
  /** True while something a person can stop is working in this chat. */
  const busy = Object.values(data.live).some((view) => view.run.trigger !== "listen");
  return { thread, busy, add };
}
