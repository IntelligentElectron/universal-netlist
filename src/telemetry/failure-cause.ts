/**
 * The error behind a failure that is reported to the client in plain words.
 *
 * A reader that cannot follow a file tells the client so without offsets or record
 * names, and keeps what it threw as the error's `cause`. The tool turns the error into
 * a result, which carries the message alone. Noting the cause here hands it to the
 * telemetry of the same call, so the category and the log are of the real failure and
 * a defect of ours is not counted as a damaged file. Nothing noted reaches a result.
 */

import { AsyncLocalStorage } from "node:async_hooks";

interface Noted {
  cause?: unknown;
}

const noted = new AsyncLocalStorage<Noted>();

/** Run a call, and return what it noted with its result. A throw passes through. */
export const withFailureCause = async <T>(
  run: () => Promise<T>,
  note: Noted = {}
): Promise<{ result: T; cause: unknown }> => {
  const result = await noted.run(note, run);
  return { result, cause: note.cause };
};

/** Note the cause of an error that is about to become a result. */
export const noteFailureCause = (error: unknown): void => {
  const note = noted.getStore();
  if (note && error instanceof Error && error.cause !== undefined) note.cause = error.cause;
};
