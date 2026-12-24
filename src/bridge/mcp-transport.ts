import type { IncomingMessage, ServerResponse } from "node:http";
import crypto from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

type McpHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

// Clients often reconnect without closing, so cap how many sessions are kept.
const MAX_SESSIONS = 100;

let handler: McpHandler | null = null;

/** Each client session gets its own transport and McpServer. */
export function initMcpSessions(createServer: () => McpServer): void {
  const sessions = new Map<string, StreamableHTTPServerTransport>();

  handler = async (req, res) => {
    const id = req.headers["mcp-session-id"];

    if (typeof id === "string") {
      const existing = sessions.get(id);
      if (!existing) {
        // 404 tells the client to start a new session.
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32001, message: "Session not found" }, id: null }));
        return;
      }
      // Re-insert so the least recently used session is evicted first.
      sessions.delete(id);
      sessions.set(id, existing);
      await existing.handleRequest(req, res);
      return;
    }

    let body: unknown;
    if (req.method === "POST") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }));
        return;
      }

      // Some clients (Joey) ping before initializing to check reachability.
      const message = body as { method?: unknown; id?: unknown } | null;
      if (message?.method === "ping" && message.id !== undefined) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: {} }));
        return;
      }
    }

    const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
      onsessioninitialized: (sessionId) => {
        sessions.set(sessionId, transport);
        const oldest = sessions.keys().next().value;
        if (sessions.size > MAX_SESSIONS && oldest !== undefined) {
          void sessions.get(oldest)?.close();
          sessions.delete(oldest);
        }
      },
    });
    transport.onclose = () => {
      if (transport.sessionId) sessions.delete(transport.sessionId);
    };
    await createServer().connect(transport);
    await transport.handleRequest(req, res, body);
  };
}

export function getMcpHandler(): McpHandler | null {
  return handler;
}
