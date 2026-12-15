import assert from "node:assert/strict";
import test from "node:test";
import { Workspace } from "./workspace.js";

function browser() {
  return {
    readyState: 1,
    frames: [],
    send(line) {
      this.frames.push(JSON.parse(line));
    },
    close() {
      this.readyState = 3;
    },
  };
}

test("a returning browser gets one ordered replay before following live events", async () => {
  const first = browser();
  const workspace = new Workspace(first);
  const commands = [];
  workspace.relay = { sendStdin: (line) => commands.push(JSON.parse(line)) };
  const emit = (frame) => workspace.forward(JSON.stringify(frame));

  emit({ ready: true });
  emit({ seq: 1 });
  first.close();
  emit({ seq: 2 });
  const next = browser();
  await workspace.resume(next);
  const [{ id }] = commands;
  assert.deepEqual(commands, [{ id, op: "replay", from: 1 }]);

  emit({ seq: 3 }); // Arrives live before Towline acknowledges the cursor.
  emit({ id, result: null });
  emit({ seq: 1 });
  emit({ seq: 2 });
  assert.deepEqual(next.frames, [{ seq: 1 }, { seq: 2 }]);
  emit({ seq: 3 });
  emit({ seq: 4 });
  assert.deepEqual(next.frames.slice(2), [
    { seq: 3 },
    { ready: true, resumed: true },
    { seq: 4 },
  ]);
});

test("only the latest browser can finish recovery, even with no events", async () => {
  const workspace = new Workspace(browser());
  const commands = [];
  workspace.relay = { sendStdin: (line) => commands.push(JSON.parse(line)) };
  workspace.forward('{"ready":true}');
  const first = browser();
  const next = browser();
  await workspace.resume(first);
  await workspace.resume(next);
  assert.equal(first.readyState, 3);
  workspace.forward(JSON.stringify({ id: commands[0].id, result: null }));
  assert.deepEqual(next.frames, []);
  workspace.forward(JSON.stringify({ id: commands[1].id, result: null }));
  assert.deepEqual(next.frames, [{ ready: true, resumed: true }]);
});

test("turn completion waits for the reconnect diff even if it fails", async () => {
  const workspace = new Workspace(browser());
  let running = false;
  let attempts = 0;
  async function run() {
    assert.equal(running, false, "concurrent git commands");
    running = true;
    await Promise.resolve();
    running = false;
    if (++attempts === 1) throw new Error("failed refresh");
    return { stdout: "final diff" };
  }
  workspace.box = { commands: { run } };
  const reconnect = workspace.diff();
  const completion = workspace.diff();
  await assert.rejects(reconnect, /failed refresh/);
  assert.equal((await completion).stdout, "final diff");
});
