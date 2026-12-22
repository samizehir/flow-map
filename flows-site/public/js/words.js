// Counting words in a piece's Markdown, shared by the server (which stores the
// count, so plateaus can be sized by it) and the reader (the reading-pace check).
//
// Links count their text, not their address; citation marks like [1] and
// Markdown punctuation don't count; each Chinese or Japanese character counts as
// one word, since those scripts don't separate words with spaces.

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const WORD = /[\p{L}\p{N}]+(?:['’\-.][\p{L}\p{N}]+)*/gu;

export function countWords(markdown) {
  if (!markdown) return 0;
  let text = String(markdown)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // [text](address) -> text
    .replace(/\[\d+\]/g, ' ') // citation marks
    .replace(/<https?:[^>\s]*>|https?:\/\/\S+/g, ' x '); // a bare address is one word
  let n = 0;
  text = text.replace(CJK, () => {
    n++;
    return ' ';
  });
  for (const _ of text.matchAll(WORD)) n++;
  return n;
}
