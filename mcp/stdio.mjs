#!/usr/bin/env node
/* ==========================================================================
   Vida Acadêmica · Servidor MCP Local (stdio)
   Uso: node mcp/stdio.mjs (ou `npm run mcp`)
   Compatível com Claude Desktop, Cursor, Antigravity, VS Code e Gemini CLI.
   ========================================================================== */

import readline from "node:readline";
import { createOfferingsSyncService } from "../server/ufop-offerings-fetcher.mjs";
import { createAcademicRuntime } from "./engine-loader.mjs";
import { createMcpCapabilities } from "./tools.mjs";
import { createMcpDispatcher } from "./protocol.mjs";

const offeringsService = createOfferingsSyncService();
const runtime = createAcademicRuntime({ offeringsService });
const capabilities = createMcpCapabilities(runtime);
const dispatcher = createMcpDispatcher(capabilities);

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity
});

rl.on("line", async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    process.stdout.write(
      JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n"
    );
    return;
  }

  try {
    const response = await dispatcher.handlePayload(parsed);
    if (response !== null) {
      process.stdout.write(JSON.stringify(response) + "\n");
    }
  } catch (err) {
    process.stderr.write(`[vida-academica-mcp] error: ${err instanceof Error ? err.message : String(err)}\n`);
  }
});

rl.on("close", () => {
  process.exit(0);
});
