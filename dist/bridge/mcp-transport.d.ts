import type { IncomingMessage, ServerResponse } from "node:http";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
type McpHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;
/** Each client session gets its own transport and McpServer. */
export declare function initMcpSessions(createServer: () => McpServer): void;
export declare function getMcpHandler(): McpHandler | null;
export {};
