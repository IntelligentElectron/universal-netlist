/**
 * The decoder of a `.Z` file, the output of Unix `compress` (LZW): an ODB++ job may store
 * any of its files this way (docs/odbpp-format.md §2).
 *
 * The stream is two magic bytes, a byte that gives the widest code (its low five bits) and
 * whether code 256 clears the table (its top bit), then codes of 9 bits growing to the
 * widest, low bit first. `compress` writes codes in groups of eight, and a change of width
 * or a clear skips to the end of the group it happens in.
 */

/** Whether the bytes begin as a `.Z` file. */
export const isLzw = (bytes: Uint8Array): boolean => bytes[0] === 0x1f && bytes[1] === 0x9d;

/** The bytes a `.Z` file holds, or an error message. */
export const unlzw = (input: Uint8Array, maxOutput = 512 * 2 ** 20): Uint8Array | string => {
  if (!isLzw(input) || input.length < 3) return "it does not begin as a compressed file";
  const maxBits = input[2] & 0x1f;
  const clears = (input[2] & 0x80) !== 0;
  if (maxBits < 9 || maxBits > 16) return "it states a code width this reader does not read";
  const limit = 1 << maxBits;
  const prefix = new Uint16Array(limit);
  const suffix = new Uint8Array(limit);
  for (let i = 0; i < 256; i++) suffix[i] = i;
  const stack = new Uint8Array(limit);

  let out = new Uint8Array(Math.max(1024, input.length * 3));
  let length = 0;
  const push = (byte: number) => {
    if (length === out.length) {
      const grown = new Uint8Array(out.length * 2);
      grown.set(out);
      out = grown;
    }
    out[length++] = byte;
  };

  const end = input.length * 8;
  let bits = 9;
  let position = 24; // in bits
  let group = position; // where the groups of eight codes of this width began
  const skipGroup = () => {
    const size = bits * 8;
    position = group + Math.ceil((position - group) / size) * size;
    group = position;
  };
  let free = clears ? 257 : 256;
  let previous = -1;
  let last = 0;

  for (;;) {
    if (free > (bits === maxBits ? limit : (1 << bits) - 1) && bits < maxBits) {
      skipGroup();
      bits++;
    }
    if (position + bits > end) break;
    const at = position >> 3;
    const word = input[at] | ((input[at + 1] ?? 0) << 8) | ((input[at + 2] ?? 0) << 16);
    const code = (word >> (position & 7)) & ((1 << bits) - 1);
    position += bits;

    if (previous < 0) {
      if (code > 255) return "it is damaged";
      previous = last = code;
      push(code);
      continue;
    }
    if (code === 256 && clears) {
      skipGroup();
      bits = 9;
      free = 256;
      continue;
    }
    let top = 0;
    let walk = code;
    if (code >= free) {
      if (code > free) return "it is damaged";
      stack[top++] = last;
      walk = previous;
    }
    while (walk >= 256) {
      stack[top++] = suffix[walk];
      walk = prefix[walk];
    }
    last = suffix[walk];
    stack[top++] = last;
    if (length + top > maxOutput) return "it is larger than this reader reads";
    while (top) push(stack[--top]);
    if (free < limit) {
      prefix[free] = previous;
      suffix[free] = last;
      free++;
    }
    previous = code;
  }
  return out.subarray(0, length);
};
