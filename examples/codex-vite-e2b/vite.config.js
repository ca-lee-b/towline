import { defineConfig, loadEnv } from "vite";
import tailwind from "@tailwindcss/vite";
import { WebSocketServer } from "ws";
import { Sandbox } from "e2b";
import { readFile } from "node:fs/promises";

async function session(socket, keys) {
  let box,
    relay,
    started = false;
  const send = (value) => {
    if (socket.readyState === 1) socket.send(JSON.stringify(value));
  };
  send({ missingKeys: Object.keys(keys).filter((name) => !keys[name]) });
  socket.once("close", () => box?.kill().catch(() => {}));
  socket.on("message", async (raw) => {
    try {
      const message = JSON.parse(raw);
      if (!started) {
        started = true;
        const e2b = keys.e2b || message.e2b?.trim();
        const codex = keys.codex || message.codex?.trim();
        if (!e2b || !codex) throw new Error("Both API keys are required.");
        box = await Sandbox.create({
          apiKey: e2b,
          timeoutMs: 20 * 60 * 1000,
        });
        if (socket.readyState !== 1) {
          await box.kill();
          return;
        }
        await box.commands.run(
          "mkdir -p ~/.codex ~/workspace /tmp/controller && chmod 700 ~/.codex && cd ~/workspace && git init -q && git -c user.name=Example -c user.email=example@localhost commit --allow-empty -qm Start && git tag workspace-start && cd /tmp/controller && npm install ws@8 @openai/codex",
          { timeoutMs: 180000 },
        );
        await box.files.write(
          "/home/user/.codex/auth.json",
          JSON.stringify({ OPENAI_API_KEY: codex }),
        );
        await box.files.write(
          "/home/user/.codex/config.toml",
          'approval_policy = "never"\nsandbox_mode = "danger-full-access"\n',
        );
        await box.files.write(
          "/tmp/towline",
          new Uint8Array(await readFile(".towline")).buffer,
        );
        await box.files.write(
          "/tmp/controller/relay.cjs",
          await readFile("relay.cjs", "utf8"),
        );
        let buffer = "";
        relay = box.commands.run(
          "chmod 700 /tmp/towline && exec node /tmp/controller/relay.cjs",
          {
            background: true,
            stdin: true,
            timeoutMs: 0,
            onStdout(chunk) {
              buffer += chunk;
              let end;
              while ((end = buffer.indexOf("\n")) >= 0) {
                const line = buffer.slice(0, end);
                buffer = buffer.slice(end + 1);
                if (line.trim() && socket.readyState === 1) socket.send(line);
              }
            },
          },
        );
        (await relay)
          .wait()
          .catch(() => {})
          .finally(() => socket.close());
      } else if (message.op === "diff") {
        try {
          const result = await box.commands.run(
            "cd ~/workspace && git add -N -- . && git diff --no-ext-diff --no-color refs/tags/workspace-start --",
          );
          send({ id: message.id, diff: result.stdout });
        } catch (error) {
          send({
            id: message.id,
            error: "Could not refresh changes: " + error.message,
          });
        }
      } else {
        await (await relay).sendStdin(JSON.stringify(message) + "\n");
      }
    } catch (error) {
      send({ error: String(error.message), id: undefined });
      socket.close();
    }
  });
}

export default defineConfig({
  server: { host: "127.0.0.1" },
  plugins: [
    tailwind(),
    {
      name: "sandbox-chat",
      configureServer(server) {
        const env = loadEnv(server.config.mode, server.config.envDir, [
          "E2B_API_KEY",
          "OPENAI_API_KEY",
        ]);
        const keys = {
          e2b: env.E2B_API_KEY?.trim(),
          codex: env.OPENAI_API_KEY?.trim(),
        };
        const ws = new WebSocketServer({ noServer: true });
        server.httpServer.on("upgrade", (req, socket, head) => {
          if (req.url !== "/session") return;
          if (
            req.headers.origin !== "http://" + req.headers.host ||
            !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host)
          )
            return socket.destroy();
          ws.handleUpgrade(req, socket, head, (client) =>
            session(client, keys),
          );
        });
      },
    },
  ],
});
