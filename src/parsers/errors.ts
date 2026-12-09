/**
 * An error whose message is written for the person who asked, and reaches them as it is.
 * A reader reports any other failure in plain words, with the thrown error as its cause.
 */
export class StatedError extends Error {}

/**
 * A design whose own file shows that this server cannot read it, such as an OrCAD
 * design saved in a Capture format older than the one its parser reads. The message
 * says why and what to do about it; `list_schematics` lists the design as unsupported
 * with that message, and a query reports it as its error.
 */
export class UnsupportedDesignError extends StatedError {}
