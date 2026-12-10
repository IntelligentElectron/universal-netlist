import { describe, it, expect, beforeAll } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { createServer } from "./server.js";
import {
  cadenceHandler,
  findHandler,
  getSupportedExtensions,
  parseDesign,
} from "./parsers/index.js";

/**
 * Tool metadata as the Connectors Directory requires it.
 *
 * Every tool must carry a title and say whether it can write, because those
 * annotations decide what a client can run without asking the user first. A
 * submission with a tool missing either one is rejected, and the failure is
 * invisible from the source alone, so these assertions go through a real
 * client and read the tool list off the wire.
 */

/** No Cadence export tool is registered; every registered tool is read-only. */
const WRITING_TOOLS: string[] = [];

/** As much of a tool result as these assertions read. */
type ToolResult = { isError?: boolean; content?: Array<{ text?: string }> };

type ListedTool = {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: { additionalProperties?: boolean; properties?: Record<string, unknown> };
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
};

let tools: ListedTool[];
let client: Client;

beforeAll(async () => {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([client.connect(clientTransport), createServer().connect(serverTransport)]);
  tools = (await client.listTools()).tools as ListedTool[];
});

describe("server identity", () => {
  it("announces itself as universal-netlist", () => {
    expect(client.getServerVersion()?.name).toBe("universal-netlist");
  });
});

describe("bad arguments", () => {
  it("refuses arguments that are no object with the arguments the tool takes", async () => {
    for (const [name, takes] of [
      ["get_board_overview", "board (required)"],
      ["list_boards", "path, pattern"],
    ])
      for (const args of [null, [], "str", 5]) {
        const result = (await client.request(
          { method: "tools/call", params: { name, arguments: args as never } },
          CallToolResultSchema
        )) as ToolResult;
        expect(result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
        const text = result.content?.[0]?.text ?? "";
        expect(text).toContain(`The arguments are: ${takes}`);
        expect(text).not.toMatch(/"code"|"expected"/);
      }
  });

  it("refuses a missing or mistyped argument with the arguments the tool takes", async () => {
    const missing = (await client.callTool({ name: "list_nets", arguments: {} })) as ToolResult;
    expect(missing.content?.[0]?.text).toContain(
      'Missing argument "schematic". The arguments are: schematic (required), design_variant, max_results, offset.'
    );
    const typed = (await client.callTool({
      name: "list_nets",
      arguments: { schematic: 5, max_results: 2.5 },
    })) as ToolResult;
    expect(typed.content?.[0]?.text).toContain('"schematic" takes a text, not 5.');
    expect(typed.content?.[0]?.text).toContain('"max_results" takes a whole number, not 2.5.');
  });

  it("refuses an item of the wrong type, an empty or blank value and one out of range in one sentence each", async () => {
    const text = async (name: string, args: Record<string, unknown>) =>
      ((await client.callTool({ name, arguments: args })) as ToolResult).content?.[0]?.text ?? "";
    const cases: [string, Record<string, unknown>, string][] = [
      [
        "query_xnet_by_net",
        { schematic: "a.DSN", net: "N", skip_prefixes: [1] },
        'Each item of "skip_prefixes" is a text, not 1. The arguments are: schematic (required), net (required), skip_prefixes, include_dns, design_variant, max_results, offset.',
      ],
      [
        "list_components",
        { schematic: "a.DSN", prefix: "" },
        '"prefix" takes a value, not an empty one. The arguments are: schematic (required), prefix (required), include_dns, design_variant, max_results, offset.',
      ],
      [
        "get_board_overview",
        { board: " " },
        '"board" takes the path of a board file or an ODB++ job folder, not a blank text. The arguments are: board (required).',
      ],
      [
        "query_page",
        { schematic: "a.DSN", page: "P", max_results: 0 },
        '"max_results" takes a whole number of 1 or more, not 0. The arguments are: schematic (required), page (required), max_results, offset.',
      ],
      [
        "query_board_net",
        { board: "a.brd", pattern: ".", detail: "all" },
        `"detail" takes one of 'summary', 'full', not 'all'.`,
      ],
    ];
    for (const [name, args, message] of cases) {
      const answer = await text(name, args);
      expect(answer, name).toMatch(/^MCP error -32602: /);
      expect(answer, name).toContain(message);
      // no field path left over from the validator, no zod wording
      expect(answer, name).not.toMatch(/ at [a-z_]+(\[\d+\])?$|Invalid input|Too small|expected/);
    }
  });
});

describe("removed Cadence MCP features", () => {
  it("omits DAT and exporter guidance from instructions and tool metadata", async () => {
    const advertised = JSON.stringify({ instructions: client.getInstructions(), tools });
    expect(advertised).not.toMatch(
      /\bDAT\b|\bHDL\b|\.cpm\b|pstxnet|pstxprt|pstchip|export_cadence_netlist/i
    );
  });

  it("does not register or execute the exporter even if a client knows its name", async () => {
    expect(tools.map((tool) => tool.name)).not.toContain("export_cadence_netlist");
    const result = (await client.callTool({
      name: "export_cadence_netlist",
      arguments: { schematic: "/not-opened.DSN" },
    })) as ToolResult;
    expect(result.isError).toBe(true);
    expect(result.content?.[0]?.text).toContain("not found");
  });

  it.each(["pstxnet.dat", "PSTXNET.DAT", "design.cpm", "DESIGN.CPM"])(
    "rejects %s through MCP queries and direct handler dispatch",
    async (file) => {
      expect(findHandler(file)).toBeUndefined();
      await expect(parseDesign(file)).rejects.toThrow("Unsupported design format");
      await expect(cadenceHandler.parse(file)).rejects.toThrow("Query the .DSN schematic");
      const result = (await client.callTool({
        name: "list_nets",
        arguments: { schematic: file },
      })) as ToolResult;
      const body = JSON.parse(result.content![0].text!);
      // the file is missing, and its name is no schematic's
      expect(body.error).toMatch(/^File not found: |is not a schematic file/);
      expect(body.nets).toBeUndefined();
    }
  );

  it("lists only the schematic when HDL and standalone DAT designs are nearby", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mcp-cadence-"));
    try {
      for (const file of ["board.DSN", "hdl.cpm", "pstxnet.dat", "pstxprt.dat", "pstchip.dat"]) {
        await writeFile(join(dir, file), "test");
      }
      const result = (await client.callTool({
        name: "list_schematics",
        arguments: { path: dir },
      })) as ToolResult;
      expect(result.isError).not.toBe(true);
      const listed = JSON.parse(result.content![0].text!);
      expect(listed.schematics).toMatchObject([
        {
          name: "board",
          path: join(dir, "board.DSN"),
          design_variants: [{ name: "<Default>", is_default: true }],
        },
      ]);
      expect(cadenceHandler.extensions).toEqual([".dsn"]);
      expect(getSupportedExtensions()).not.toContain(".cpm");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("server instructions", () => {
  it("keep agents on the tools and off the binary's command line", () => {
    const instructions = client.getInstructions();
    expect(instructions).toContain("Read designs only through these tools.");
    expect(instructions).toContain(
      "its command line is for agents without MCP; do not run it from a shell"
    );
  });
});

describe("tool annotations", () => {
  it("registers every tool with a title", () => {
    const untitled = tools.filter((t) => !t.title?.trim()).map((t) => t.name);
    expect(untitled).toEqual([]);
  });

  it("registers every tool with a read-only hint", () => {
    const unannotated = tools
      .filter((t) => typeof t.annotations?.readOnlyHint !== "boolean")
      .map((t) => t.name);
    expect(unannotated).toEqual([]);
  });

  it("marks exactly the writing tools as not read-only", () => {
    const writers = tools.filter((t) => t.annotations?.readOnlyHint === false).map((t) => t.name);
    expect(writers.sort()).toEqual([...WRITING_TOOLS].sort());
  });

  it("marks every writing tool destructive, and no read-only tool", () => {
    for (const tool of tools) {
      const readOnly = tool.annotations?.readOnlyHint;
      expect(tool.annotations?.destructiveHint, tool.name).toBe(!readOnly);
    }
  });

  it("reports every tool as closed-world, since all of them read local files", () => {
    for (const tool of tools) {
      expect(tool.annotations?.openWorldHint, tool.name).toBe(false);
    }
  });

  it("keeps tool names within the 64-character directory limit", () => {
    const overlong = tools.filter((t) => t.name.length > 64).map((t) => t.name);
    expect(overlong).toEqual([]);
  });

  it("gives every tool a description", () => {
    const undescribed = tools.filter((t) => !t.description?.trim()).map((t) => t.name);
    expect(undescribed).toEqual([]);
  });

  it("exposes the design_variant selector on every design query, and no list_variants tool", () => {
    expect(tools.map((tool) => tool.name)).not.toContain("list_variants");
    const queries = [
      "list_components",
      "list_nets",
      "search_nets",
      "search_components_by_refdes",
      "search_components_by_mpn",
      "search_components_by_description",
      "query_component",
      "query_xnet_by_net",
      "query_xnet_by_pin",
      "run_erc",
    ];
    for (const name of queries) {
      expect(tools.find((tool) => tool.name === name)?.inputSchema?.properties).toHaveProperty(
        "design_variant"
      );
    }
  });

  it("includes DNS parts by default when listing and searching, and leaves them out when traversing", () => {
    const defaultOf = (name: string): unknown => {
      const properties = tools.find((tool) => tool.name === name)?.inputSchema?.properties as
        Record<string, { default?: unknown }> | undefined;
      return properties?.include_dns?.default;
    };
    for (const name of [
      "list_components",
      "search_components_by_refdes",
      "search_components_by_mpn",
      "search_components_by_description",
    ]) {
      expect(defaultOf(name), name).toBe(true);
    }
    for (const name of ["query_xnet_by_net", "query_xnet_by_pin", "run_erc"]) {
      expect(defaultOf(name), name).toBe(false);
    }
  });
});

/**
 * Arguments the schema does not define are refused rather than dropped.
 *
 * A tool declared with a plain shape is parsed by an object that strips what it
 * does not recognise, so a misspelled argument arrives as no argument at all.
 * Where the argument was optional that is silent: the default runs and the tool
 * answers a question nobody asked, in a well-formed result with nothing in it to
 * check. `list_schematics` searched the server's working directory that way, and
 * `run_erc` ran every rule that way. Declaring each tool with `z.strictObject`
 * turns both into an error naming the argument.
 */
describe("unrecognised arguments", () => {
  it("declares every tool closed to arguments it does not define", () => {
    const open = tools
      .filter((t) => t.inputSchema?.additionalProperties !== false)
      .map((t) => t.name);
    expect(open).toEqual([]);
  });

  /** The refusal arrives as an error result, and it names the argument. */
  const refusalFor = async (name: string, args: Record<string, unknown>): Promise<string> => {
    const result = (await client.callTool({ name, arguments: args })) as ToolResult;
    expect(result.isError, `${name} accepted ${JSON.stringify(args)}`).toBe(true);
    return result.content?.[0]?.text ?? "";
  };

  it("refuses a misspelled optional argument instead of running the default", async () => {
    // The real mistake: `path` is what the tool takes, `searchPath` is what the
    // function behind it takes, and the near-miss used to search the server's
    // working directory without saying so.
    expect(await refusalFor("list_schematics", { search_path: "/tmp" })).toContain(
      'Unrecognized key: "search_path"'
    );
  });

  it("refuses a misspelled optional argument on a tool that selects its own work", async () => {
    // `include_rules` is the argument; `rules` used to be dropped, which ran
    // every rule and reported that as the selection.
    expect(
      await refusalFor("run_erc", {
        schematic: "/does/not/matter.kicad_pro",
        rules: ["net.single_pin"],
      })
    ).toContain('Unrecognized key: "rules"');
  });

  it("still accepts the arguments a tool does define", async () => {
    const result = (await client.callTool({
      name: "list_schematics",
      arguments: { path: "/nonexistent-on-purpose", max_results: 1 },
    })) as ToolResult;
    // Reaching the tool at all is the point; the directory is missing, so it
    // reports that rather than a validation failure.
    expect(result.content?.[0]?.text ?? "").toContain("Folder not found");
  });
});
