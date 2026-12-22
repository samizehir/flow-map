// The kinds of connection between pieces, shared by the server and the browser.
//
// Every connection is declared by the newer piece and runs from the piece it
// connects to (source) into the newer piece (target). A critique, a comment or
// building on carries ideas from the source into the target, so its path has an
// arrow; related ideas are simply joined, with no direction.
//
// The order matters: it is the order in the form's dropdown, the order of the
// "Read on" list, and how close each kind sits to its piece on the map
// (critiques closest, related ideas furthest).

export const CONNECTION_KINDS = ['critique', 'comment', 'builds_on', 'related'];

export const KINDS = {
  critique: { label: 'Critique', plural: 'Critiques', response: 'critiques this piece', responds: 'this piece critiques it', distance: 62 },
  comment: { label: 'Comment', plural: 'Comments', response: 'comments on this piece', responds: 'this piece comments on it', distance: 84 },
  builds_on: { label: 'Builds on', plural: 'Builds on', response: 'builds on this piece', responds: 'this piece builds on it', distance: 110 },
  related: { label: 'Related ideas', plural: 'Related ideas', response: '', responds: '', distance: 140 },
};

/** Anything unknown (or missing, as in older data) counts as building on. */
export const normaliseKind = (kind) => (CONNECTION_KINDS.includes(kind) ? kind : 'builds_on');

/** Whether ideas flow along this kind of connection (an arrow), or it just joins two pieces. */
export const isDirected = (kind) => normaliseKind(kind) !== 'related';

export const kindRank = (kind) => CONNECTION_KINDS.indexOf(normaliseKind(kind));
