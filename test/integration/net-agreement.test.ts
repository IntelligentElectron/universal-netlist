/**
 * Every net a schematic tool reports is a name `list_nets` returns for the same
 * design and build. This runs the tools that name nets on every fixture design
 * `list_schematics` finds: `query_component` on every part, `run_erc`, and, on a
 * design with no named variants (`query_page` takes no variant), `query_page` on
 * every page, read through its pages, each answer within the character budget. An
 * unconnected pin's `NC` is held to the same rule.
 */

import { describe, expect, it } from "vitest";
import { callTool } from "../../src/tools/index.js";
import { loadNetlist } from "../../src/service/load-netlist.js";
import { serviceContextFromEnvironment } from "../../src/service/context.js";
import { FIXTURES, hasFixtures } from "../utils.js";
import { wholePage } from "../helpers/query-page.js";

type Pin = { net?: string } | string;
type Listed = { path: string; error?: string; design_variants?: { name: string }[] };

const context = serviceContextFromEnvironment();
const call = (tool: string, args: Record<string, unknown>) =>
  callTool(tool, args, context) as Promise<Record<string, unknown>>;

const designs: Listed[] = hasFixtures
  ? ((
      (await callTool("list_schematics", {
        path: FIXTURES,
        max_depth: 8,
        max_results: 10_000,
      })) as { schematics: Listed[] }
    ).schematics ?? [])
  : [];

const netOf = (pin: Pin): string | undefined => (typeof pin === "string" ? pin : pin.net);

describe.skipIf(!hasFixtures)("every net a tool reports is a list_nets name", () => {
  for (const design of designs.filter((d) => !d.error)) {
    const named = design.design_variants?.filter((v) => v.name !== "<Default>") ?? [];
    const variant = named[0]?.name;
    it(
      design.path.slice(FIXTURES.length + 1),
      async () => {
        const listed = await call("list_nets", {
          schematic: design.path,
          design_variant: variant,
          max_results: 1_000_000,
        });
        if (listed.error) return; // a design the tools refuse names no nets
        const nets = new Set(listed.nets as string[]);
        const strays = new Set<string>();
        const check = (net: string | undefined, where: string) => {
          if (net !== undefined && !nets.has(net)) strays.add(`${where}: ${net}`);
        };

        const netlist = await loadNetlist(design.path, variant, context);
        if ("error" in netlist) throw new Error(netlist.error);
        for (const refdes of Object.keys(netlist.components)) {
          const part = await call("query_component", {
            schematic: design.path,
            design_variant: variant,
            refdes,
          });
          for (const [pin, entry] of Object.entries((part.pins ?? {}) as Record<string, Pin>))
            check(netOf(entry), `query_component ${refdes}.${pin}`);
        }

        const erc = await call("run_erc", {
          schematic: design.path,
          design_variant: variant,
          max_results: 1_000_000,
        });
        // A net or pin rule lists nets by name, or keys its findings by net.
        for (const level of ["errors", "warnings"]) {
          const rules = (erc[level] ?? {}) as Record<string, unknown>;
          for (const [rule, findings] of Object.entries(rules)) {
            if (!rule.startsWith("net.") && !rule.startsWith("pin.")) continue;
            const named = Array.isArray(findings)
              ? findings.map((f) => (typeof f === "string" ? f : (f as { net?: string }).net))
              : Object.keys(findings as object);
            for (const net of named) check(net, `run_erc ${rule}`);
          }
        }

        if (named.length === 0) {
          const pages = await call("list_pages", { schematic: design.path });
          for (const { page } of (pages.pages ?? []) as { page: string }[]) {
            // every answer within the budget, and together the page whole, each item once
            const view = (await wholePage(
              { schematic: design.path, page },
              context
            )) as unknown as Record<string, unknown>;
            for (const part of (view.parts ?? []) as { refdes: string; pins: Pin[] }[])
              for (const pin of part.pins) check(netOf(pin), `query_page ${page} ${part.refdes}`);
            for (const wire of (view.wires ?? []) as { net?: string }[])
              check(wire.net, `query_page ${page} wire`);
          }
        }

        expect([...strays].slice(0, 20)).toEqual([]);
      },
      300_000
    );
  }
});
