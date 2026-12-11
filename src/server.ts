/**
 * The MCP server of Universal Netlist
 *
 * Model Context Protocol server for querying EDA netlists.
 * Supports Cadence OrCAD/CIS, Altium Designer, KiCad, and Universal Netlist formats.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { VERSION } from "./version.js";
import { withTelemetry, instrumentMcpToolCalls, initOtel } from "./telemetry/index.js";
import { SERVER_INSTRUCTIONS } from "./descriptions.js";
import { TOOLS, agentArguments, argumentRefusal, runTool } from "./tools/index.js";
import { serviceContextFromEnvironment, type ServiceContext } from "./service/context.js";

// =============================================================================
// Helper Functions
// =============================================================================

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

/**
 * Format a result as MCP tool response content. A result carrying an `image`
 * (render_page, render_board) sends it as image content, followed by the rest as JSON text.
 */
export const formatResult = (result: unknown): { content: Content[] } => {
  if (result && typeof result === "object" && "image" in result) {
    const { image, ...rest } = result as { image: { data: string; mimeType: string } };
    return {
      content: [
        { type: "image", data: image.data, mimeType: image.mimeType },
        { type: "text", text: JSON.stringify(rest, null, 2) },
      ],
    };
  }
  return { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
};

// =============================================================================
// Server Setup
// =============================================================================

/**
 * Create and configure the MCP server.
 *
 * Every tool comes from the registry in `tools/index.ts`, which the command
 * line reads too, so both offer the same names, arguments and defaults. The
 * tools read designs through `context`: by default the local disk, with the
 * environment's `kicad-cli` and password settings.
 */
export const createServer = (
  context: ServiceContext = serviceContextFromEnvironment()
): McpServer => {
  const server = new McpServer(
    {
      name: "universal-netlist",
      version: VERSION,
    },
    {
      // No `capabilities.tools` here: from SDK 1.32.2 a declared capability makes
      // McpServer register its tools/call handler in this constructor, before
      // instrumentMcpToolCalls can wrap it, and calls the SDK rejects would go
      // unrecorded. registerTool declares the capability with the first tool.
      instructions: SERVER_INSTRUCTIONS,
    }
  );

  // Wrap the complete SDK tools/call path so schema rejections are measured
  // before the SDK has a chance to return without invoking a tool handler.
  const assertToolCallsInstrumented = instrumentMcpToolCalls(server);

  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        annotations: tool.annotations,
        inputSchema: tool.inputSchema,
      },
      withTelemetry(tool.name, async (args: Record<string, unknown>) =>
        formatResult(await runTool(tool, agentArguments(tool, args), context))
      )
    );
  }
  assertToolCallsInstrumented();
  refuseBadArguments(server);

  return server;
};

type RequestHandler = (
  request: { params?: { name?: unknown; arguments?: unknown } },
  extra: { requestId: string | number; sessionId?: string }
) => Promise<unknown>;

/**
 * A tools/call whose arguments the tool's schema refuses is answered here,
 * before the SDK sees it, with `argumentRefusal`: one sentence per problem and
 * the arguments the tool takes. The SDK's own answer appends zod's field path
 * to each message, and an `arguments` that is no object (null, a list, a text,
 * a number) fails its request schema with the raw issue list. The call is
 * recorded by telemetry like any call the SDK refuses.
 */
const refuseBadArguments = (server: McpServer): void => {
  // shortcut: the SDK offers no hook ahead of its request schema, so its private
  // handler map is wrapped; recheck on an SDK upgrade (server.test.ts covers it).
  const handlers = (server.server as unknown as { _requestHandlers: Map<string, RequestHandler> })
    ._requestHandlers;
  const registered = handlers.get("tools/call");
  if (!registered) return;
  handlers.set("tools/call", async (request, extra) => {
    const name = String(request.params?.name ?? "");
    const tool = TOOLS.find((t) => t.name === name);
    // absent arguments are no arguments, as the SDK reads them; null is refused
    const args = request.params?.arguments;
    const parsed = tool?.inputSchema.safeParse(args === undefined ? {} : args);
    if (!tool || !parsed || parsed.success) return registered(request, extra);
    const result = {
      content: [
        {
          type: "text" as const,
          text: `MCP error -32602: ${argumentRefusal(tool.inputSchema, parsed.error)}`,
        },
      ],
      isError: true,
    };
    return withTelemetry(name, async () => result, {
      id: String(extra.requestId),
      ...(extra.sessionId ? { sessionId: extra.sessionId } : {}),
    })({});
  });
};

/**
 * Run the MCP server with stdio transport.
 */
export const runServer = async (): Promise<void> => {
  // Opt-in OpenTelemetry (no-op unless OTEL_* env is configured).
  await initOtel({ serviceName: "universal-netlist", serviceVersion: VERSION });
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
};
