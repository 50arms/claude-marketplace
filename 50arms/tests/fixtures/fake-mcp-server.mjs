// A stand-in for the platform MCP server behind the plugin's start entry, for the update's start check (scripts/check-server-start.mjs). It prints the plugin folder it "runs" on one
// stderr line (as the start script does) and answers `initialize` and `tools/list` over newline-delimited JSON. FAKE_FOLDER names the folder, FAKE_VERSION the version in the description
// of `restart_notice` (none: no marker), FAKE_MODE: `ok`, `exit` (ends before it answers), `silent` (never answers), `stubborn` (answers, then ignores its input closing).
import { createInterface } from "node:readline";

const mode = process.env.FAKE_MODE ?? "ok";
if (process.env.FAKE_FOLDER) process.stderr.write(`${process.env.FAKE_FOLDER}\n`);
if (mode === "exit") process.exit(3);
if (mode === "silent") setInterval(() => {}, 1000);
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  if (mode === "silent") return;
  const message = JSON.parse(line);
  if (message.method === "initialize") send({ id: message.id, result: { protocolVersion: "2024-11-05", capabilities: {}, serverInfo: { name: "fake", version: "0" } } });
  if (message.method === "tools/list") {
    const description = process.env.FAKE_VERSION ? `@50arms/platform-mcp ${process.env.FAKE_VERSION}. Tells the agent about an update.` : "Tells the agent about an update.";
    send({ id: message.id, result: { tools: [{ name: "50arms_api", description: "x" }, { name: "restart_notice", description }] } });
  }
});
lines.on("close", () => {
  if (mode === "stubborn") setInterval(() => {}, 1000);
  else process.exit(0);
});
