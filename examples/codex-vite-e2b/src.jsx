import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  Cable,
  GitPullRequest,
  KeyRound,
  LoaderCircle,
  SquareTerminal,
  Square,
} from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import "./style.css";

function App() {
  const socket = useRef(),
    pending = useRef(new Map()),
    bottom = useRef();
  const [stage, setStage] = useState("setup"),
    [error, setError] = useState(""),
    [rows, update] = useState([]);
  const [busy, setBusy] = useState(""),
    [turn, setTurn] = useState(""),
    [draft, setDraft] = useState("");
  const [models, setModels] = useState([]),
    [model, setModel] = useState(""),
    [changing, setChanging] = useState(false);
  const [patch, setPatch] = useState(""),
    [show, setShow] = useState(false);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [rows, busy]);
  function command(op, fields = {}) {
    const id = crypto.randomUUID();
    pending.current.set(id, { op, ...fields });
    socket.current.send(JSON.stringify({ id, op, ...fields }));
  }
  function message(frame) {
    if (frame.ready) {
      setStage("chat");
      command("list_models");
      return;
    }
    const request = pending.current.get(frame.id);
    if (request) pending.current.delete(frame.id);
    if (frame.diff !== undefined) {
      setPatch(frame.diff);
      return;
    }
    if (request?.op === "set_model_settings") setChanging(false);
    if (frame.error) {
      setError(frame.error);
      if (request?.op === "send") setBusy("");
      return;
    }
    if (request?.op === "list_models") setModels(frame.result);
    if (request?.op === "set_model_settings")
      setModel(frame.result.model || "");
    if (request?.op === "send") setTurn(frame.result.turnId);
    const { method, params: p } = frame.event || {};
    if (
      method === "item/agentMessage/delta" ||
      (method === "item/completed" && p.item.type === "agentMessage")
    ) {
      const id = p.itemId ?? p.item.id;
      update((old) => {
        const row = old.find((r) => r.id === id);
        const text =
          p.delta !== undefined ? (row?.text || "") + p.delta : p.item.text;
        return row
          ? old.map((r) => (r.id === id ? { ...r, text } : r))
          : [...old, { id, text, role: "Codex" }];
      });
      setBusy("Responding");
    } else if (method === "item/started")
      setBusy(
        { commandExecution: "Running command", fileChange: "Editing files" }[
          p.item.type
        ] || "Thinking",
      );
    else if (method === "turn/completed") {
      setBusy("");
      setTurn("");
      if (p.turn.error) setError(p.turn.error.message);
      command("diff");
    }
  }
  function connect(e) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    setError("");
    setStage("connecting");
    const ws = new WebSocket("ws://" + location.host + "/session");
    socket.current = ws;
    ws.onopen = () => ws.send(JSON.stringify(values));
    ws.onmessage = (e) => message(JSON.parse(e.data));
    ws.onclose = () => {
      setStage("setup");
      setBusy("");
      setChanging(false);
      setTurn("");
      setError(
        (old) =>
          old ||
          "Session disconnected. Connect again to start a new workspace.",
      );
    };
    setPatch("");
    update([]);
    setShow(false);
    setModel("");
    setModels([]);
    pending.current.clear();
  }
  function submit(e) {
    e.preventDefault();
    if (!draft.trim() || busy || changing) return;
    command("send", { text: draft });
    update((old) => [
      ...old,
      { id: crypto.randomUUID(), role: "You", text: draft },
    ]);
    setDraft("");
    setError("");
    setBusy("Thinking");
  }
  return (
    <div className="flex h-dvh flex-col">
      <header className="flex items-center justify-between border-b border-stone-200 px-6 py-4">
        <span className="flex items-center gap-2 font-semibold">
          <Cable size={21} /> Towline{" "}
          <span className="ml-2 border-l border-stone-300 pl-3 text-sm font-normal text-stone-500">
            Codex workspace
          </span>
        </span>
        {stage === "chat" && (
          <Button variant="outline" onClick={() => setShow(!show)}>
            <GitPullRequest />
            {show ? "Chat" : "Changes"}
          </Button>
        )}
      </header>
      {error && (
        <p role="alert" className="mx-auto max-w-xl p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {stage !== "chat" ? (
        <form
          onSubmit={connect}
          className="m-auto grid w-full max-w-sm gap-5 p-5"
        >
          <KeyRound className="text-primary" />
          <h1 className="text-3xl font-semibold tracking-tight">
            Connect your workspace
          </h1>
          <p className="text-sm text-stone-600">
            Run Codex in a fresh E2B sandbox.
          </p>
          {[
            ["e2b", "E2B API key"],
            ["codex", "OpenAI API key"],
          ].map(([name, label]) => (
            <label className="grid gap-2 text-sm font-medium" key={name}>
              {label}
              <Input required name={name} type="password" autoComplete="off" />
            </label>
          ))}
          <Button disabled={stage === "connecting"}>
            {stage === "connecting" ? (
              <>
                <LoaderCircle className="animate-spin" />
                Starting sandbox…
              </>
            ) : (
              "Connect"
            )}
          </Button>
        </form>
      ) : show ? (
        <main className="mx-auto w-full max-w-4xl overflow-auto p-6">
          <h1 className="mb-6 text-2xl font-semibold">Workspace changes</h1>
          {patch ? (
            patch
              .split(/^(?=diff --git )/m)
              .filter(Boolean)
              .map((file, i) => (
                <details
                  open
                  key={i}
                  className="mb-3 rounded-lg border border-stone-200 bg-white"
                >
                  <summary className="cursor-pointer p-3 font-mono text-sm">
                    {file.split("\n")[0]}
                  </summary>
                  <pre className="overflow-auto border-t border-stone-200 p-3 text-xs">
                    {file
                      .split("\n")
                      .slice(1)
                      .map((line, i) => (
                        <div
                          key={i}
                          className={
                            line.startsWith("+")
                              ? "bg-green-50 text-green-900"
                              : line.startsWith("-")
                                ? "bg-red-50 text-red-900"
                                : ""
                          }
                        >
                          {line || " "}
                        </div>
                      ))}
                  </pre>
                </details>
              ))
          ) : (
            <p>No changes yet.</p>
          )}
        </main>
      ) : (
        <main
          className={
            "mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col px-5 " +
            (!rows.length ? "justify-center" : "")
          }
        >
          <section
            aria-label="Conversation"
            className={rows.length ? "min-h-0 flex-1 overflow-auto py-8" : ""}
          >
            {rows.map((r) => (
              <article className="mb-6" key={r.id}>
                <h2 className="mb-2 text-xs font-semibold text-stone-500">
                  {r.role}
                </h2>
                <p className="whitespace-pre-wrap break-words">{r.text}</p>
              </article>
            ))}
            {busy && (
              <p
                role="status"
                className="flex items-center gap-2 text-sm text-stone-500"
              >
                <LoaderCircle size={15} className="animate-spin" />
                {busy}
              </p>
            )}
            <div ref={bottom} />
          </section>
          {!rows.length && (
            <h1 className="mb-6 flex items-center justify-center gap-3 text-3xl font-semibold tracking-tight">
              <SquareTerminal /> What shall we build?
            </h1>
          )}
          <form
            onSubmit={submit}
            className="mb-6 rounded-xl border border-stone-300 bg-white p-3 shadow-sm"
          >
            <Textarea
              aria-label="Message Codex"
              placeholder="Ask Codex to build something…"
              className="resize-none border-0 shadow-none"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  e.currentTarget.form.requestSubmit();
                }
              }}
            />
            <div className="mt-2 flex items-center justify-between">
              <select
                aria-label="Model"
                className="max-w-3/4 rounded px-2 py-1 text-sm"
                value={model}
                disabled={!!busy || changing}
                onChange={(e) => {
                  setChanging(true);
                  command("set_model_settings", {
                    model: e.target.value || null,
                  });
                }}
              >
                <option value="">Default model</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              {busy ? (
                <Button
                  type="button"
                  aria-label="Stop response"
                  disabled={!turn}
                  onClick={() => command("interrupt", { turnId: turn })}
                >
                  <Square />
                </Button>
              ) : (
                <Button
                  aria-label="Send message"
                  disabled={!draft.trim() || changing}
                >
                  <ArrowUp />
                </Button>
              )}
            </div>
          </form>
        </main>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
