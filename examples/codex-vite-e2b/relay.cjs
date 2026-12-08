// Runs inside E2B. Only Towline connects to this loopback socket.
const { WebSocketServer } = require("ws");
const readline = require("node:readline");
const { spawn } = require("node:child_process");
const server = new WebSocketServer({ host: "127.0.0.1", port: 8765 });
server.once("listening", () => {
  const child = spawn(
    "/tmp/towline",
    [
      "-endpoint",
      "ws://127.0.0.1:8765",
      "-dir",
      "/home/user/workspace",
      "-codex",
      "/tmp/controller/node_modules/.bin/codex",
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  child.once("exit", () => process.exit(1));
});
server.once("connection", (socket) => {
  socket.once("close", () => process.exit(1));
  socket.on("message", (data) => console.log(data.toString()));
  console.log(JSON.stringify({ ready: true }));
  readline
    .createInterface({ input: process.stdin })
    .on("line", (line) => socket.send(line));
});
