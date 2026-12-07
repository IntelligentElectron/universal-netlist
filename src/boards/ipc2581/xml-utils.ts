/**
 * XML line utilities for IPC-2581 files.
 *
 * IPC-2581 XML is well-formatted (one element per line), so regex
 * attribute extraction works without a DOM/SAX parser. This keeps dependencies
 * minimal.
 */

import { readText, type FileReader } from "../../parsers/context.js";

const attrRegexCache = new Map<string, RegExp>();

/**
 * Extract an XML attribute value from a line by name.
 * Returns undefined if the attribute is not found.
 */
export const attr = (line: string, name: string): string | undefined => {
  let regex = attrRegexCache.get(name);
  if (!regex) {
    regex = new RegExp(`${name}="([^"]*)"`, "i");
    attrRegexCache.set(name, regex);
  }
  const match = line.match(regex);
  return match?.[1];
};

/**
 * Extract a numeric XML attribute value from a line.
 * Returns undefined if the attribute is not found or is not a valid number.
 */
export const numAttr = (line: string, name: string): number | undefined => {
  const value = attr(line, name);
  if (value === undefined) return undefined;
  const num = parseFloat(value);
  return isNaN(num) ? undefined : num;
};

/**
 * Callback for processing lines.
 * Return `false` to stop early.
 */
export type LineHandler = (line: string, lineNumber: number) => void | false;

/**
 * A file's lines, split as Node's readline splits them: at LF, CRLF or a lone
 * CR, with no empty line after a final line break.
 */
const readLines = async (files: FileReader, filePath: string): Promise<string[]> => {
  const lines = (await readText(files, filePath)).split(/\r\n|\n|\r/);
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
};

/**
 * Pass every line of a file through a handler.
 * The handler can return `false` to stop early.
 */
export const streamAllLines = async (
  files: FileReader,
  filePath: string,
  handler: LineHandler
): Promise<void> => scanLines(await readLines(files, filePath), handler);

/**
 * Load an entire file into memory as a string array, split at LF only.
 * Use when multiple passes over the same file are needed.
 */
export const loadAllLines = async (files: FileReader, filePath: string): Promise<string[]> =>
  (await readText(files, filePath)).split("\n");

/**
 * Iterate an in-memory line array with the same LineHandler interface as streamAllLines.
 */
export const scanLines = (lines: string[], handler: LineHandler): void => {
  for (let i = 0; i < lines.length; i++) {
    if (handler(lines[i], i + 1) === false) break;
  }
};
