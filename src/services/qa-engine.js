'use strict';

// Words to ignore during keyword scoring (English stop-words)
const STOP_WORDS = new Set([
  'a','an','the','is','it','in','on','at','to','for','of','and','or','but',
  'not','with','this','that','are','was','were','be','been','by','from','as',
  'do','did','has','have','had','can','could','will','would','should','may',
  'might','shall','what','how','why','when','where','who','which','i','you',
  'he','she','we','they','my','your','his','her','our','its','their','me',
  'him','us','them','if','so','no','yes','just','also','about','into','than',
]);

/**
 * Tokenise text into lower-cased meaningful words.
 * @param {string} text
 * @returns {string[]}
 */
function tokenize(text) {
  return text
    .toLowerCase()
    .split(/\W+/)
    .filter(t => t.length > 2 && !STOP_WORDS.has(t));
}

/**
 * Score a single chunk against a query (normalized keyword overlap).
 * @param {string[]} queryTokens   pre-tokenised query
 * @param {{ text: string }} chunk
 * @returns {number} 0..∞  (higher = more relevant)
 */
function scoreChunk(queryTokens, chunk) {
  if (!queryTokens.length) return 0;
  const qSet = new Set(queryTokens);
  const cTokens = tokenize(chunk.text);
  let hits = 0;
  for (const t of cTokens) {
    if (qSet.has(t)) hits++;
  }
  return hits / qSet.size;
}

/**
 * Answer a question using a flat list of indexed chunks.
 *
 * @param {string} question
 * @param {{ docName: string, index: number, text: string, charStart: number, charEnd: number }[]} allChunks
 * @returns {{ answer: string, citations: { docName: string, chunkIndex: number, excerpt: string, score: number }[] }}
 */
function query(question, allChunks) {
  if (!allChunks || allChunks.length === 0) {
    return {
      answer: 'No indexed documents yet. Select a document and click Index first.',
      citations: [],
    };
  }

  const qTokens = tokenize(question);
  if (!qTokens.length) {
    return {
      answer: 'Please enter a question with at least one meaningful word.',
      citations: [],
    };
  }

  const scored = allChunks
    .map(c => ({ ...c, score: scoreChunk(qTokens, c) }))
    .sort((a, b) => b.score - a.score);

  const top = scored.slice(0, 3).filter(c => c.score > 0);

  if (!top.length) {
    return {
      answer: 'No relevant content found. Try rephrasing your question or indexing more documents.',
      citations: [],
    };
  }

  const best = top[0];
  const excerpt = best.text.length > 400 ? best.text.slice(0, 400) + '…' : best.text;
  const answer = excerpt;

  const citations = top.map(c => ({
    docName:    c.docName,
    chunkIndex: c.index,
    excerpt:    c.text.length > 200 ? c.text.slice(0, 200) + '…' : c.text,
    score:      Math.round(c.score * 100) / 100,
  }));

  return { answer, citations };
}

module.exports = { query, scoreChunk, tokenize };
