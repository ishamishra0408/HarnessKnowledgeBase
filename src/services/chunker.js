'use strict';

/**
 * Split text into overlapping-free chunks aligned to paragraph boundaries.
 *
 * Strategy (in order):
 *   1. Split on double-newlines (paragraph breaks).
 *   2. If a single paragraph exceeds maxChars, split it on single newlines.
 *   3. If a single line still exceeds maxChars, hard-split at maxChars.
 *
 * Accumulated paragraphs are flushed into a new chunk whenever adding the
 * next paragraph would exceed maxChars.
 *
 * @param {string} content
 * @param {number} [maxChars=500]
 * @returns {{ index: number, text: string, charStart: number, charEnd: number }[]}
 */
function chunkText(content, maxChars = 500) {
  if (!content || !content.trim()) return [];

  // Collect leaf segments (sub-paragraph pieces that fit within maxChars)
  const segments = [];
  for (const para of content.split(/\n\n+/)) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if (trimmed.length <= maxChars) {
      segments.push(trimmed);
    } else {
      // Split large paragraph on single newlines
      let lineBuf = '';
      for (const line of trimmed.split('\n')) {
        const l = line.trim();
        if (!l) continue;
        if (lineBuf && lineBuf.length + l.length + 1 > maxChars) {
          segments.push(lineBuf);
          lineBuf = l;
        } else {
          lineBuf = lineBuf ? lineBuf + '\n' + l : l;
        }
        // Hard-split lines that are themselves over maxChars
        while (lineBuf.length > maxChars) {
          segments.push(lineBuf.slice(0, maxChars));
          lineBuf = lineBuf.slice(maxChars);
        }
      }
      if (lineBuf) segments.push(lineBuf);
    }
  }

  // Accumulate segments into chunks
  const chunks = [];
  let buf = '';
  let charCursor = 0;

  function flush() {
    if (!buf) return;
    chunks.push({
      index:    chunks.length,
      text:     buf,
      charStart: charCursor,
      charEnd:   charCursor + buf.length,
    });
    charCursor += buf.length + 2; // account for the '\n\n' separator
    buf = '';
  }

  for (const seg of segments) {
    if (buf && buf.length + seg.length + 2 > maxChars) flush();
    buf = buf ? buf + '\n\n' + seg : seg;
  }
  flush();

  return chunks;
}

module.exports = { chunkText };
