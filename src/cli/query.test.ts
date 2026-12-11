/**
 * The query command line through the real entry point, in a child process,
 * as an agent in a sandbox runs it.
 */
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { fixturePath, hasFixtures } from "../../test/utils.js";
import { CACHE_DIR_ENV, CACHE_ENV } from "../service/disk-cache.js";

const ENTRY = path.resolve(__dirname, "../index.ts");
const scratch = mkdtempSync(path.join(tmpdir(), "query-cli-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const cli = (args: string[], env: NodeJS.ProcessEnv = {}) => {
  const result = spawnSync(process.execPath, ["--import", "tsx", ENTRY, ...args], {
    encoding: "utf-8",
    input: "",
    env: {
      ...process.env,
      [CACHE_ENV]: "",
      [CACHE_DIR_ENV]: "",
      NODE_NO_WARNINGS: "1",
      ...env,
    },
  });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
};

describe("query command line", () => {
  it("lists every tool in --help", () => {
    const { code, stdout } = cli(["--help"]);
    expect(code).toBe(0);
    expect(stdout).toContain("query_xnet_by_net");
    expect(stdout).toContain("<tool> --help");
  });

  it("refuses a word that is no command or tool, instead of starting the server", () => {
    const { code, stderr } = cli(["serch_nets", "board.DSN"]);
    expect(code).toBe(2);
    expect(stderr).toContain("'serch_nets' is not a command or a tool");
    expect(stderr).toContain("search_nets");
  });

  it("refuses a first word that starts with a dash and is no flag, instead of starting the server", () => {
    for (const word of ["--list_nets", "--foo", "-", "--"]) {
      const { code, stderr } = cli([word, "board.DSN"]);
      expect(code, word).toBe(2);
      expect(stderr).toContain(`'${word}' is not a command or a tool`);
      expect(stderr).toContain("search_nets");
    }
  });

  it("lists export_schematic in --help and on an unknown word, as a command-line tool", () => {
    const help = cli(["--help"]);
    expect(help.stdout).toContain("Command-line tools (not offered over MCP):");
    expect(help.stdout).toContain("export_schematic");

    const typo = cli(["export-design", "board.DSN"]);
    expect(typo.code).toBe(2);
    expect(typo.stderr).toContain("export_schematic");
  });

  it("refuses a flag the tool does not have with the flags it has, and an unknown tool with the tools", () => {
    const flag = cli(["query_xnet_by_net", "board.DSN", "--nope", "x"]);
    expect(flag.code).toBe(2);
    expect(flag.stderr).toContain("Unknown flag '--nope'.");
    expect(flag.stderr).toContain(
      "usage: universal-netlist query_xnet_by_net <schematic> --net <text> [--skip_prefixes <text> ...]"
    );
    const tool = cli(["no_such_tool", "board.DSN"]);
    expect(tool.code).toBe(2);
    expect(tool.stderr).toContain("'no_such_tool' is not a command or a tool.");
    expect(tool.stderr).toContain("list_schematics");
    expect(tool.stderr).toContain("query_board_layer");
  });

  it("names the 2.0 tool and flag in place of a 1.x or pcb-lens one", () => {
    const renamed = cli(["query_xnet_by_net_name", "board.DSN"]);
    expect(renamed.code).toBe(2);
    expect(renamed.stderr).toBe(
      "error: 'query_xnet_by_net_name' is 'query_xnet_by_net' since 2.0.0; run 'universal-netlist query_xnet_by_net --help' for its flags.\n"
    );
    expect(cli(["--get_pcb_net", "a.brd"]).stderr).toContain("is 'query_board_net' since 2.0.0");
    const removed = cli(["get_pcb_drc", "a.brd"]);
    expect(removed.code).toBe(2);
    expect(removed.stderr).toContain("'get_pcb_drc' was removed in 2.0.0");
    const flag = cli(["query_xnet_by_net", "--design", "board.DSN", "--net", "X"]);
    expect(flag.code).toBe(2);
    expect(flag.stderr).toContain("Unknown flag '--design'. It is --schematic since 2.0.0.");
    // a 1.x flag the tool has no replacement for gets no hint
    expect(cli(["get_board_overview", "a.brd", "--type", "x"]).stderr).not.toContain("since 2.0.0");
  }, 60_000);

  it("prints a tool's help from the registry", () => {
    const { code, stdout } = cli(["query_xnet_by_net", "--help"]);
    expect(code).toBe(0);
    expect(stdout).toContain("Usage: universal-netlist query_xnet_by_net <schematic> --net");
    expect(stdout).toContain("--skip_prefixes");
  });

  it("names a missing required flag on stderr, with the usage line, and exits 2", () => {
    const { code, stdout, stderr } = cli(["query_component", "--refdes", "U1"]);
    expect(code).toBe(2);
    expect(stdout).toBe("");
    expect(stderr).toContain("--schematic is required.");
    expect(stderr).toContain("usage: universal-netlist query_component");
  });

  it("refuses a fractional number, an empty value and a valued --cache as usage errors", () => {
    const cases: [string[], string][] = [
      [
        ["search_nets", "a.DSN", "--pattern=0", "--max_results=1.5"],
        "--max_results takes a whole number, not 1.5.",
      ],
      [["list_components", "a.DSN", "--prefix="], "--prefix takes a value, not an empty one."],
      [
        ["list_nets", "a.DSN", "--design_variant="],
        "--design_variant takes a value, not an empty one.",
      ],
      [
        ["query_page", "a.DSN", "--page=P", "--max_results=0"],
        "--max_results takes a whole number of 1 or more, not 0.",
      ],
      [["list_nets", "a.DSN", "--cache=false"], "--cache takes no value."],
      [["list_nets", ""], "The schematic takes a value, not an empty one."],
      // a blank board or design path is an empty one, given first or as a flag
      [["get_board_overview", "   "], "The board takes a value, not an empty one."],
      [["get_board_overview", "--board=\t"], "--board takes a value, not an empty one."],
      [["get_board_overview", "--board="], "--board takes a value, not an empty one."],
      [["get_board_overview", "a.brd", "--cache"], "Unknown flag '--cache'."],
      [["list_nets", "a.DSN", "--cache", "--cache"], "--cache is given twice."],
      [["list_nets", "a.DSN", `--${"x".repeat(5000)}`], "Unknown flag '--xxx"],
    ];
    for (const [args, message] of cases) {
      const { code, stdout, stderr } = cli(args);
      expect(code, args.join(" ")).toBe(2);
      expect(stdout).toBe("");
      expect(stderr).toContain(message);
      expect(stderr.includes("[--cache]")).toBe(args[0] !== "get_board_overview");
      expect(stderr.length).toBeLessThan(1000);
    }
    // one process per case: a loaded CI runner takes several seconds for them all
  }, 60_000);

  it("names the argument of a wrong choice and its values, as a flag", () => {
    const { code, stderr } = cli(["run_drc", "a.kicad_pcb", "--checks", "clearance"]);
    expect(code).toBe(2);
    expect(stderr).toContain("Each item of --checks is one of 'open', 'short',");
    expect(stderr).not.toContain("--open");
    expect(cli(["list_board_components", "a.brd", "--side", "middle"]).stderr).toContain(
      "--side takes one of 'top', 'bottom', not 'middle'."
    );
  });
});

describe.skipIf(!hasFixtures)("query command line on a design", () => {
  const design = fixturePath("cadence", "multio", "MULTIO.DSN");

  it("prints compact JSON for a pipe and exits 0", () => {
    const { code, stdout } = cli(["search_nets", design, "--pattern", "^GPIO"]);
    expect(code).toBe(0);
    expect(stdout.trim().split("\n")).toHaveLength(1);
    expect(JSON.parse(stdout)).toEqual({
      design_variant: "<Default>",
      results: { MULTIO: ["GPIO0/2", "GPIO1/3", "GPIO14"] },
    });
  });

  it("reads a command word as a value, not a command", () => {
    const { code, stdout } = cli(["search_nets", design, "--pattern", "help"]);
    expect(JSON.parse(stdout)).toHaveProperty("design_variant");
    expect(code).toBe(0);
  });

  it("exits 1 on a result with an error field", () => {
    const { code, stdout } = cli(["query_xnet_by_net", design, "--net=NOPE"]);
    expect(code).toBe(1);
    expect(JSON.parse(stdout).error).toContain("Net 'NOPE' not found");
  });

  it("ends quietly when the reader closes the pipe first, as `| head` does", async () => {
    const child = spawn(process.execPath, ["--import", "tsx", ENTRY, "list_nets", design], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NODE_NO_WARNINGS: "1" },
    });
    child.stdout.destroy();
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk));
    const code = await new Promise((resolve) => child.on("close", resolve));
    expect(stderr).toBe("");
    expect(code).toBe(0);
  });

  it("keeps parses on disk with --cache, in the directory named", () => {
    const dir = path.join(scratch, "cache");
    const first = cli(["list_nets", design, "--cache"], {
      XDG_CACHE_HOME: "",
      [CACHE_DIR_ENV]: dir,
    });
    expect(first.code).toBe(0);
    expect(readdirSync(dir).filter((name) => name.endsWith(".json")).length).toBeGreaterThan(0);
    const second = cli(["list_nets", design], { [CACHE_DIR_ENV]: dir });
    expect(second.stdout).toBe(first.stdout);
  });

  it("answers from a corrupt cache entry by parsing", () => {
    const dir = path.join(scratch, "corrupt");
    cli(["list_nets", design], { [CACHE_DIR_ENV]: dir });
    for (const name of readdirSync(dir)) writeFileSync(path.join(dir, name), "{ not json");
    const { code, stdout } = cli(["list_nets", design], { [CACHE_DIR_ENV]: dir });
    expect(code).toBe(0);
    expect(JSON.parse(stdout).nets).toContain("GPIO14");
  });

  it.skipIf(process.platform === "win32")(
    "answers when the cache directory cannot be written",
    () => {
      const locked = path.join(scratch, "locked");
      mkdirSync(locked);
      chmodSync(locked, 0o500);
      try {
        const { code, stdout, stderr } = cli(["list_nets", design], {
          [CACHE_DIR_ENV]: path.join(locked, "cache"),
        });
        expect(code).toBe(0);
        expect(stderr).toBe("");
        expect(JSON.parse(stdout).nets).toContain("GPIO14");
      } finally {
        chmodSync(locked, 0o700);
      }
    }
  );
});
