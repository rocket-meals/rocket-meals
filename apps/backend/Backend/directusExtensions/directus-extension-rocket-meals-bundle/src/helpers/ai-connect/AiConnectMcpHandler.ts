import { AI_CONNECT_ACCOUNT_TOOLS } from './AiConnectAccountTools';
import { AI_CONNECT_TOOLS, AiConnectTool, AiConnectToolContext, AiConnectToolError } from './AiConnectTools';

/**
 * Ein schlanker MCP-Server (Model Context Protocol) über „Streamable HTTP“, ohne Sitzungen.
 *
 * Jede Anfrage ist ein JSON-RPC-Aufruf per `POST`, die Antwort kommt direkt als JSON zurück (kein
 * Server-Sent-Events-Stream nötig, die Spezifikation erlaubt beides). Unterstützt werden genau die
 * Methoden, die ein Client für Werkzeuge braucht: `initialize`, `ping`, `tools/list`, `tools/call`.
 *
 * Bewusst ohne das MCP-SDK: Das zieht viele Abhängigkeiten ins Bundle, und für vier Methoden lohnt
 * sich das nicht.
 */

export const AI_CONNECT_SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = ['2025-11-25', '2025-06-18', '2025-03-26'];

export const AI_CONNECT_SERVER_INSTRUCTIONS =
  'Rocket Meals is a canteen (Mensa) app. You act for the connected user and can do everything the user can do in the app, with the same rights. ' +
  'For food questions start with get_my_preferences, then use get_menu. Always point out offers listed in contains_avoided_markings, the user marked these markings (often allergens) as avoided. ' +
  'Prices are in EUR for the price group of the user. Marking data comes from the canteen operator and can be incomplete, so recommend checking the labels on site for allergies. ' +
  'For everything else use list_collections, describe_collection, read_items, create_items, update_items and delete_items. Personal settings live in profiles (see get_my_account). ' +
  'Ask the user before you change or delete something they did not clearly ask for. Password, e-mail and deleting the account are only possible in the app.';

type JsonRpcId = string | number | null;

type JsonRpcRequest = {
  jsonrpc?: unknown;
  id?: JsonRpcId;
  method?: unknown;
  params?: unknown;
};

export type McpHttpResult = { status: number; body: unknown | null };

const JSON_RPC_PARSE_ERROR = -32700;
const JSON_RPC_INVALID_REQUEST = -32600;
const JSON_RPC_METHOD_NOT_FOUND = -32601;
const JSON_RPC_INVALID_PARAMS = -32602;
const JSON_RPC_INTERNAL_ERROR = -32603;

function rpcResult(id: JsonRpcId, result: unknown) {
  return { jsonrpc: '2.0', id, result };
}

function rpcError(id: JsonRpcId, code: number, message: string) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

export class AiConnectMcpHandler {
  constructor(
    private readonly serverVersion: string,
    private readonly tools: readonly AiConnectTool[] = [...AI_CONNECT_TOOLS, ...AI_CONNECT_ACCOUNT_TOOLS],
  ) {}

  static negotiateProtocolVersion(requested: unknown): string {
    return typeof requested === 'string' && AI_CONNECT_SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : AI_CONNECT_SUPPORTED_PROTOCOL_VERSIONS[0]!;
  }

  /** Meldung eines Directus Fehlers mit Status 400 bis 499 (Rechte, ungültige Daten), sonst `null`. */
  static readClientError(error: unknown): string | null {
    if (typeof error !== 'object' || error === null) {
      return null;
    }
    const status = (error as { status?: unknown }).status;
    if (typeof status !== 'number' || status < 400 || status >= 500) {
      return null;
    }
    const code = (error as { code?: unknown }).code;
    const message = (error as { message?: unknown }).message;
    return (typeof code === 'string' ? code + ': ' : '') + (typeof message === 'string' ? message : 'Request failed.');
  }

  /** Verarbeitet den Body eines `POST` auf den MCP-Endpoint. */
  async handle(body: unknown, context: AiConnectToolContext): Promise<McpHttpResult> {
    if (Array.isArray(body) || typeof body !== 'object' || body === null) {
      return { status: 400, body: rpcError(null, Array.isArray(body) ? JSON_RPC_INVALID_REQUEST : JSON_RPC_PARSE_ERROR, 'Expected a single JSON-RPC message.') };
    }
    const message = body as JsonRpcRequest;
    if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      // Antworten des Clients (z. B. auf Rückfragen des Servers) gibt es hier nicht, die nehmen wir einfach an.
      const isResponse = message.jsonrpc === '2.0' && message.id !== undefined && message.method === undefined;
      return isResponse ? { status: 202, body: null } : { status: 400, body: rpcError(message.id ?? null, JSON_RPC_INVALID_REQUEST, 'Invalid JSON-RPC request.') };
    }
    const isNotification = message.id === undefined || message.id === null;
    if (isNotification) {
      return { status: 202, body: null };
    }
    const id = message.id as JsonRpcId;
    const params = (typeof message.params === 'object' && message.params !== null ? message.params : {}) as Record<string, unknown>;
    return { status: 200, body: await this.dispatch(id, message.method, params, context) };
  }

  private async dispatch(id: JsonRpcId, method: string, params: Record<string, unknown>, context: AiConnectToolContext) {
    switch (method) {
      case 'initialize':
        return rpcResult(id, {
          protocolVersion: AiConnectMcpHandler.negotiateProtocolVersion(params['protocolVersion']),
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'rocket-meals', title: 'Rocket Meals', version: this.serverVersion },
          instructions: AI_CONNECT_SERVER_INSTRUCTIONS,
        });
      case 'ping':
        return rpcResult(id, {});
      case 'tools/list':
        return rpcResult(id, {
          tools: this.tools.map((tool) => ({
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            annotations: tool.annotations ?? { readOnlyHint: true, openWorldHint: false },
          })),
        });
      case 'tools/call':
        return this.callTool(id, params, context);
      default:
        return rpcError(id, JSON_RPC_METHOD_NOT_FOUND, 'Method not found: ' + method);
    }
  }

  private async callTool(id: JsonRpcId, params: Record<string, unknown>, context: AiConnectToolContext) {
    const tool = this.tools.find((entry) => entry.name === params['name']);
    if (!tool) {
      return rpcError(id, JSON_RPC_INVALID_PARAMS, 'Unknown tool: ' + String(params['name']));
    }
    const args = (typeof params['arguments'] === 'object' && params['arguments'] !== null ? params['arguments'] : {}) as Record<string, unknown>;
    try {
      const result = await tool.run(args, context);
      return rpcResult(id, {
        content: [{ type: 'text', text: JSON.stringify(result) }],
        structuredContent: result,
        isError: false,
      });
    } catch (error) {
      if (error instanceof AiConnectToolError) {
        // Fehler, die die KI selbst beheben kann (falsches Datum, unbekannte Mensa), gehen als Werkzeug-Ergebnis zurück.
        return rpcResult(id, { content: [{ type: 'text', text: error.message }], isError: true });
      }
      const clientError = AiConnectMcpHandler.readClientError(error);
      if (clientError) {
        // Fehler von Directus wie fehlende Rechte (403) oder ungültige Daten (400): Die KI kann darauf reagieren.
        return rpcResult(id, { content: [{ type: 'text', text: clientError }], isError: true });
      }
      console.error('ai-connect: tool ' + tool.name + ' failed', error);
      return rpcError(id, JSON_RPC_INTERNAL_ERROR, 'The tool failed. Please try again later.');
    }
  }
}
