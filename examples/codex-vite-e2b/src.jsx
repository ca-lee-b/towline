import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUp,
  GitPullRequest,
  KeyRound,
  LoaderCircle,
  SquareTerminal,
  Square,
} from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "./ui/select";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "./ui/accordion";
import { Label } from "./ui/label";
import { Sheet, SheetTrigger, SheetContent, SheetTitle } from "./ui/sheet";
import { recordActivity } from "./activity";
import "./style.css";

function Changes({ patch }) {
  if (!patch)
    return <p className="text-sm text-neutral-600">No changes yet.</p>;
  const files = patch
    .split(/^(?=diff --git )/m)
    .filter(Boolean)
    .map((file) => {
      const lines = file.split("\n");
      return { name: lines[0], body: lines.slice(1).join("\n") };
    });
  return (
    <Accordion type="multiple" defaultValue={files.map((f) => f.name)}>
      {files.map((file) => (
        <AccordionItem key={file.name} value={file.name}>
          <AccordionTrigger className="break-all font-mono">
            {file.name}
          </AccordionTrigger>
          <AccordionContent>
            <pre className="overflow-x-auto bg-neutral-50 p-3 text-xs">
              {file.body}
            </pre>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}

function Activity({ row }) {
  const streams = Object.entries(row.streams || {});
  const summary =
    row.summary ||
    streams
      .filter(([key]) => key.startsWith("item/reasoning/summaryTextDelta:"))
      .map(([, value]) => value)
      .join("\n\n");
  const output =
    row.details?.aggregatedOutput ??
    streams
      .filter(([key]) => !key.startsWith("item/reasoning/"))
      .map(([, value]) => value)
      .join("\n");
  return (
    <article className="mb-3 border-l border-neutral-200 pl-3">
      <Accordion type="single" collapsible>
        <AccordionItem value="event" className="border-0">
          <AccordionTrigger className="py-1 text-left font-mono text-xs">
            <span className="min-w-0 break-words">
              {row.title}
              {row.status && (
                <span className="ml-2 text-neutral-500">{row.status}</span>
              )}
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <pre className="max-h-80 overflow-auto bg-neutral-50 p-3 text-xs">
              {JSON.stringify(
                { details: row.details, streams: row.streams },
                null,
                2,
              )}
            </pre>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      {summary && (
        <div className="prose prose-sm prose-neutral max-w-none">
          <Markdown remarkPlugins={[remarkGfm]} skipHtml>
            {summary}
          </Markdown>
        </div>
      )}
      {output && (
        <pre className="mt-1 max-h-48 overflow-auto bg-neutral-50 p-2 text-xs">
          {output}
        </pre>
      )}
    </article>
  );
}

function App() {
  const socket = useRef(),
    pending = useRef(new Map()),
    bottom = useRef();
  const [stage, setStage] = useState("connecting"),
    [error, setError] = useState(""),
    [rows, update] = useState([]);
  const [busy, setBusy] = useState(""),
    [turn, setTurn] = useState(""),
    [draft, setDraft] = useState("");
  const [models, setModels] = useState([]),
    [model, setModel] = useState(""),
    [changing, setChanging] = useState(false);
  const [missing, setMissing] = useState([]);
  useEffect(() => {
    connect();
    return () => {
      const ws = socket.current;
      ws.onclose = null;
      ws.close();
    };
  }, []);
  const [patch, setPatch] = useState("");
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest" });
  }, [rows, busy]);
  function command(op, fields = {}) {
    const id = crypto.randomUUID();
    pending.current.set(id, { op, ...fields });
    socket.current.send(JSON.stringify({ id, op, ...fields }));
  }
  function message(frame) {
    if (Array.isArray(frame.missingKeys)) {
      setMissing(frame.missingKeys);
      if (frame.missingKeys.length) setStage("setup");
      else socket.current.send("{}");
      return;
    }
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
    if (method && method !== "item/agentMessage/delta") {
      update((old) => recordActivity(old, frame));
    }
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
  function connect() {
    setError("");
    setStage("connecting");
    const ws = new WebSocket("ws://" + location.host + "/session");
    socket.current = ws;
    ws.onmessage = (e) => message(JSON.parse(e.data));
    ws.onclose = () => {
      setStage("disconnected");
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
      {error && (
        <p role="alert" className="mx-auto max-w-xl p-3 text-sm text-black">
          {error}
        </p>
      )}
      {stage === "disconnected" ? (
        <Button className="m-auto" onClick={connect}>
          Reconnect
        </Button>
      ) : stage === "connecting" ? (
        <p role="status" className="m-auto flex items-center gap-2">
          <LoaderCircle className="animate-spin" />
          Connecting to workspace…
        </p>
      ) : stage === "setup" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            socket.current.send(
              JSON.stringify(Object.fromEntries(new FormData(e.currentTarget))),
            );
            setStage("connecting");
          }}
          className="m-auto grid w-full max-w-sm gap-5 p-5"
        >
          <KeyRound className="text-primary" />
          <h1 className="text-3xl font-semibold tracking-tight">
            Connect your workspace
          </h1>
          <p className="text-sm text-neutral-600">
            Run Codex in a fresh E2B sandbox.
          </p>
          {[
            ["e2b", "E2B API key"],
            ["codex", "OpenAI API key"],
          ]
            .filter(([name]) => missing.includes(name))
            .map(([name, label]) => (
              <div className="grid gap-2" key={name}>
                <Label htmlFor={name}>{label}</Label>
                <Input
                  id={name}
                  required
                  name={name}
                  type="password"
                  autoComplete="off"
                />
              </div>
            ))}
          <Button>Connect</Button>
        </form>
      ) : (
        <div className="relative flex min-h-0 flex-1">
          <main
            className={
              "mx-auto flex min-h-0 min-w-0 w-full max-w-3xl flex-1 flex-col px-5 " +
              (!rows.length ? "justify-center" : "")
            }
          >
            <section
              aria-label="Conversation"
              className={rows.length ? "min-h-0 flex-1 overflow-auto py-8" : ""}
            >
              {rows.map((r) =>
                r.role === "Activity" ? (
                  <Activity key={r.id} row={r} />
                ) : (
                  <article className="mb-6" key={r.id}>
                    <h2 className="mb-2 text-xs font-semibold text-neutral-500">
                      {r.role}
                    </h2>
                    <div className="prose prose-neutral max-w-none overflow-x-auto break-words prose-headings:text-black prose-p:text-black prose-pre:bg-neutral-100 prose-pre:text-black">
                      <Markdown remarkPlugins={[remarkGfm]} skipHtml>
                        {r.text}
                      </Markdown>
                    </div>
                  </article>
                ),
              )}
              {busy && (
                <p
                  role="status"
                  className="flex items-center gap-2 text-sm text-neutral-500"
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
              className="mb-6 rounded-xl border border-neutral-300 bg-white p-3 shadow-sm"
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
                <Select
                  value={model || "default-model"}
                  disabled={!!busy || changing}
                  onValueChange={(value) => {
                    setChanging(true);
                    command("set_model_settings", {
                      model: value === "default-model" ? null : value,
                    });
                  }}
                >
                  <SelectTrigger
                    aria-label="Model"
                    className="min-w-0 max-w-1/2"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default-model">Default model</SelectItem>
                    {models.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Sheet>
                  <SheetTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      className="ml-auto mr-2 md:hidden"
                    >
                      <GitPullRequest />
                      Changes
                    </Button>
                  </SheetTrigger>
                  <SheetContent
                    side="right"
                    aria-describedby={undefined}
                    className="overflow-y-auto p-5"
                  >
                    <SheetTitle>Changes</SheetTitle>
                    <Changes patch={patch} />
                  </SheetContent>
                </Sheet>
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
          <aside
            aria-label="Workspace changes"
            className="hidden w-1/3 max-w-lg shrink-0 overflow-auto border-l border-neutral-200 p-5 md:block"
          >
            <h2 className="mb-5 font-semibold">Changes</h2>
            <Changes patch={patch} />
          </aside>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
