/* ==========================================================================
   Vida Acadêmica · Protocolo MCP (JSON-RPC 2.0 · Streamable HTTP + stdio)
   Zero dependências externas; compatível com Claude, Cursor, Antigravity,
   VS Code Copilot, Windsurf e clientes MCP Streamable HTTP (2025-03-26+).
   ========================================================================== */

const SERVER_INFO = {
  name: "vida-academica-ufop",
  version: "1.2.0"
};

const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2025-06-18", "2025-03-26", "2024-11-05"]);
const DEFAULT_PROTOCOL_VERSION = "2025-03-26";
const MAX_BODY_BYTES = 512 * 1024;

function jsonRpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function jsonRpcError(id, code, message, data = undefined) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: "2.0", id: id ?? null, error: err };
}

export function createMcpDispatcher(capabilities) {
  async function handleSingleMessage(msg) {
    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
      return jsonRpcError(msg?.id ?? null, -32600, "Invalid Request");
    }

    const isNotification = !Object.prototype.hasOwnProperty.call(msg, "id");
    const { id, method, params } = msg;

    try {
      if (method === "initialize") {
        const reqVersion = String(params?.protocolVersion || "");
        const negotiated = SUPPORTED_PROTOCOL_VERSIONS.has(reqVersion)
          ? reqVersion
          : DEFAULT_PROTOCOL_VERSION;
        return jsonRpcResult(id, {
          protocolVersion: negotiated,
          capabilities: {
            tools: { listChanged: false },
            prompts: { listChanged: false },
            resources: { subscribe: false, listChanged: false }
          },
          serverInfo: SERVER_INFO,
          instructions:
            "Servidor MCP do Vida Acadêmica UFOP. Use list_courses_and_matrices para encontrar a matriz do estudante, get_remaining_offerings para ver o que falta cursar ofertado neste semestre, plan_semester para gerar grades sem conflito e generate_webapp_import_link para entregar o link 1-clique ao Web App."
        });
      }

      if (method === "notifications/initialized" || method === "notifications/cancelled") {
        return null;
      }

      if (method === "ping") {
        return jsonRpcResult(id, {});
      }

      if (method === "tools/list") {
        return jsonRpcResult(id, { tools: capabilities.toolDefinitions });
      }

      if (method === "tools/call") {
        const toolName = String(params?.name || "");
        if (!toolName) {
          return jsonRpcError(id, -32602, "Missing tool name");
        }
        try {
          const data = await capabilities.callTool(toolName, params?.arguments || {});
          return jsonRpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
            structuredContent: data,
            isError: false
          });
        } catch (toolErr) {
          const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr);
          return jsonRpcResult(id, {
            content: [{ type: "text", text: `Erro ao executar ${toolName}: ${errMsg}` }],
            isError: true
          });
        }
      }

      if (method === "prompts/list") {
        return jsonRpcResult(id, { prompts: capabilities.promptDefinitions });
      }

      if (method === "prompts/get") {
        const promptName = String(params?.name || "");
        if (!promptName) return jsonRpcError(id, -32602, "Missing prompt name");
        const promptData = capabilities.getPrompt(promptName, params?.arguments || {});
        return jsonRpcResult(id, promptData);
      }

      if (method === "resources/list") {
        return jsonRpcResult(id, { resources: capabilities.resourceDefinitions });
      }

      if (method === "resources/read") {
        const uri = String(params?.uri || "");
        if (!uri) return jsonRpcError(id, -32602, "Missing resource uri");
        const resourceData = capabilities.readResource(uri);
        return jsonRpcResult(id, resourceData);
      }

      if (isNotification) return null;
      return jsonRpcError(id, -32601, `Method not found: ${method}`);
    } catch (err) {
      if (isNotification) return null;
      const errMsg = err instanceof Error ? err.message : String(err);
      return jsonRpcError(id, -32603, errMsg);
    }
  }

  async function handlePayload(payload) {
    if (Array.isArray(payload)) {
      if (payload.length === 0) {
        return jsonRpcError(null, -32600, "Empty batch request");
      }
      const responses = [];
      for (const item of payload) {
        const resp = await handleSingleMessage(item);
        if (resp !== null) responses.push(resp);
      }
      return responses.length > 0 ? responses : null;
    }
    return handleSingleMessage(payload);
  }

  function mcpCorsHeaders() {
    return {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version",
      "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
      "Cache-Control": "no-store"
    };
  }

  async function handleHttpRequest(req, res, baseHeaders = {}) {
    const method = (req.method || "GET").toUpperCase();
    const headers = { ...baseHeaders, ...mcpCorsHeaders() };

    if (method === "OPTIONS") {
      res.writeHead(204, headers);
      res.end();
      return;
    }

    if (method === "DELETE") {
      res.writeHead(204, headers);
      res.end();
      return;
    }

    if (method === "GET") {
      const info = JSON.stringify({
        name: SERVER_INFO.name,
        version: SERVER_INFO.version,
        transport: "streamable-http",
        protocolVersion: DEFAULT_PROTOCOL_VERSION,
        tools: capabilities.toolDefinitions.map((t) => t.name),
        usage: "Conecte seu cliente MCP (Claude, Cursor, Antigravity, VS Code) via HTTP POST neste endpoint /mcp."
      });
      res.writeHead(200, {
        ...headers,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Length": Buffer.byteLength(info)
      });
      res.end(info);
      return;
    }

    if (method !== "POST") {
      res.writeHead(405, {
        ...headers,
        Allow: "GET, POST, DELETE, OPTIONS",
        "Content-Type": "application/json; charset=utf-8"
      });
      res.end(JSON.stringify(jsonRpcError(null, -32600, "Method Not Allowed")));
      return;
    }

    let rawBody;
    try {
      rawBody = await new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
          size += chunk.length;
          if (size > MAX_BODY_BYTES) {
            reject(new Error("BODY_TOO_LARGE"));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        req.on("error", reject);
      });
    } catch (err) {
      const status = err?.message === "BODY_TOO_LARGE" ? 413 : 400;
      const body = JSON.stringify(jsonRpcError(null, -32700, status === 413 ? "Payload too large" : "Failed to read body"));
      res.writeHead(status, { ...headers, "Content-Type": "application/json; charset=utf-8" });
      res.end(body);
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      const body = JSON.stringify(jsonRpcError(null, -32700, "Parse error: invalid JSON"));
      res.writeHead(400, { ...headers, "Content-Type": "application/json; charset=utf-8" });
      res.end(body);
      return;
    }

    const result = await handlePayload(parsed);
    if (result === null) {
      res.writeHead(202, headers);
      res.end();
      return;
    }

    const out = JSON.stringify(result);
    res.writeHead(200, {
      ...headers,
      "Content-Type": "application/json; charset=utf-8",
      "Mcp-Protocol-Version": DEFAULT_PROTOCOL_VERSION,
      "Content-Length": Buffer.byteLength(out)
    });
    res.end(out);
  }

  return {
    handlePayload,
    handleHttpRequest
  };
}
