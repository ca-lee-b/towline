import { randomUUID } from "node:crypto";

// One browser at a time. Towline owns the transcript, even while detached.
export class Workspace {
  id = randomUUID();
  lastSeq = 0;
  ready = false;
  diffQueue = Promise.resolve();

  constructor(socket) {
    this.socket = socket;
  }

  async command(message) {
    await (await this.relay).sendStdin(JSON.stringify(message) + "\n");
  }

  diff() {
    // Reconnect and turn completion can both refresh the same Git index.
    const read = () =>
      this.box.commands.run(
        "cd ~/workspace && git add -N -- . && git diff --no-ext-diff --no-color refs/tags/workspace-start --",
      );
    this.diffQueue = this.diffQueue.then(read, read);
    return this.diffQueue;
  }

  resume(socket) {
    this.socket.close(4001, "Workspace opened in another tab.");
    this.socket = socket;
    if (!this.ready) return; // Still installing Codex.
    this.replayId = randomUUID();
    return this.command({ id: this.replayId, op: "replay", from: 1 });
  }

  forward(line) {
    const frame = JSON.parse(line);
    if (frame.ready) this.ready = true;
    if (frame.seq) this.lastSeq = Math.max(this.lastSeq, frame.seq);
    if (this.socket.readyState !== 1) return;

    // Live events can race the replay acknowledgement. They will arrive
    // again in order, so only start rebuilding after our own acknowledgement.
    if (this.replayId) {
      if (frame.id !== this.replayId) return;
      this.replayId = null;
      if (frame.error)
        return this.socket.close(4002, "Could not replay workspace.");
      this.through = this.lastSeq;
      if (this.through) return;
    } else {
      this.socket.send(line);
      if (!this.through || frame.seq !== this.through) return;
    }
    this.through = 0;
    this.socket.send(JSON.stringify({ ready: true, resumed: true }));
  }
}
