'use strict';

/**
 * Extract structured metadata from document content.
 *
 * @param {string} content   Raw file text
 * @param {string} filename  Original filename (used as title fallback)
 * @returns {{ title: string, headings: string[], firstPara: string }}
 */
function extractMeta(content, filename) {
  const lines = content.split('\n');

  let title    = null;
  const headings = [];
  let firstPara  = '';

  for (const raw of lines) {
    const line = raw.trimEnd();

    // Match any ATX heading (# through ######)
    const hMatch = line.match(/^(#{1,6})\s+(.+)/);
    if (hMatch) {
      const text = hMatch[2].trim();
      headings.push(text);
      // First H1 becomes the title
      if (!title && hMatch[1] === '#') title = text;
      continue;
    }

    // First non-empty, non-heading line becomes firstPara
    if (!firstPara && line.trim()) {
      firstPara = line.trim();
    }
  }

  // Fall back to filename (strip extension) when no H1 found
  if (!title) title = filename.replace(/\.(md|txt)$/i, '');

  return { title, headings, firstPara };
}

module.exports = { extractMeta };
