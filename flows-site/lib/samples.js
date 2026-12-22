// Sample articles shipped so the map is not empty on first deploy. They are
// flagged `sample = 1`, carry a "Sample" badge in the reader, and can be
// removed in one click on /admin or with `npm run clear-samples`.
//
// The flows include a deliberate cycle (follow-the-actors -> map-is-a-claim ->
// notes-that-talk -> thinking-in-loops -> follow-the-actors) so lineage
// highlighting can be checked against loops.

const NOTE = '*Sample article: it ships with the site so the map isn’t empty. The site owner can remove it from the admin page.*\n\n';

export const SAMPLE_ARTICLES = [
  {
    id: 'sample0001',
    title: 'Follow the actors',
    pen_name: 'Wren',
    summary: 'Instead of starting from big explanations, start from whoever and whatever is doing something, and trace what they connect.',
    tags: ['networks', 'method', 'ant'],
    created_at: '2026-09-02',
    body: `${NOTE}A good way to stop explaining things too early is to refuse the big words for a while. Not *society*, not *the market*, not *technology*, but whoever or whatever is visibly doing something right now.

Pick one actor and ask what it holds together. A timetable holds together trains, drivers, commuters and a promise. A footnote holds together two writers who never met.

## What changes when you trace

- You notice the work it takes for anything to stay connected.
- Explanations arrive *after* the description, not instead of it.
- The list of actors gets stranger: documents, devices and habits turn up next to people.

> Describe first. The connections you find are the explanation. [1]

The method is slow, and that is the point.`,
  },
  {
    id: 'sample0002',
    title: 'Things that make us act',
    pen_name: 'Lin',
    summary: 'A speed bump is a police officer made of concrete. Objects carry instructions, and they keep giving them when nobody is watching.',
    tags: ['objects', 'agency', 'ant'],
    created_at: '2026-09-05',
    body: `${NOTE}A speed bump is a rule that does not need anyone to enforce it. Someone decided drivers should slow down, and instead of repeating that decision every day they poured it in concrete. [1]

Once you see this you see it everywhere: door closers that insist on being polite, hotel key fobs too heavy to forget in a pocket, a form that will not submit until you tick the box.

## Delegation

Objects are where we put intentions so we do not have to keep holding them. That makes them actors in a modest, practical sense: take them away and people behave differently. [2]

None of this means objects *want* anything. It means a story about why people act leaves something out if it ignores what they are acting with.`,
  },
  {
    id: 'sample0003',
    title: 'The map is a claim',
    pen_name: 'Wren',
    summary: 'Every map argues for something: what counts, what sits near what, what can be left out. Drawing a network is no different.',
    tags: ['maps', 'method', 'networks'],
    created_at: '2026-09-11',
    body: `${NOTE}A map looks like a picture of how things are. It is closer to an argument about what matters.

Someone chose the edges of the sheet. Someone decided that rivers count and footpaths don't, that this border is a solid line and that one is dashed. Every one of those choices could have gone another way.

Network diagrams make the same kind of claim [1], and the large ones make it at scale [2]. Draw a line between two things and you have said they are related. Place two nodes close together and readers will assume they belong together, whether or not you meant it.

## So draw honestly

1. Say what a line means before you draw any.
2. Let position come from the connections, not from where you would like things to sit.
3. Leave room for what you could not trace.`,
  },
  {
    id: 'sample0004',
    title: 'Reading slowly on purpose',
    pen_name: 'M. Okafor',
    summary: 'Slowness is not a failure of reading speed. It is a method: the only way some sentences give up what they are carrying.',
    tags: ['reading', 'attention'],
    created_at: '2026-09-14',
    body: `${NOTE}Most advice about reading is advice about reading *more*. Very little of it is about reading *well*, and reading well is mostly a matter of going slower than feels efficient.

Try reading one paragraph three times. The first pass gets the gist. The second notices how the sentences lean on each other. On the third you start to disagree, and disagreement is where your own thinking begins.

> Attention is the rarest and purest form of generosity. (Simone Weil [1])

Slowness also changes what you remember. A book read fast leaves an impression. A book read slowly leaves sentences you can quote.`,
  },
  {
    id: 'sample0005',
    title: 'Margins are where thinking happens',
    pen_name: 'M. Okafor',
    summary: 'Annotation turns reading into a conversation. The notes in the margin are the first draft of your own ideas.',
    tags: ['reading', 'writing', 'notes'],
    created_at: '2026-09-20',
    body: `${NOTE}A clean book is a book nobody argued with. The margins are where a reader stops being an audience and starts being a participant. [1]

A question mark, an underline, *"but what about…?"*: these small marks are the earliest form of writing. They are tied to a specific sentence, which keeps them honest, and they are written for nobody, which keeps them brave.

The trouble is that margin notes stay trapped in the book they were written in. Ideas from one book never meet ideas from another unless you copy them out. That copying-out is where the next step starts.`,
  },
  {
    id: 'sample0006',
    title: 'Notes that talk to each other',
    pen_name: 'Tamsin Hale',
    summary: 'A note is most useful when it links to other notes. Over time the links, not the notes, become the thinking.',
    tags: ['notes', 'writing', 'networks'],
    created_at: '2026-09-27',
    body: `${NOTE}Collecting notes is easy. Making them useful is about one habit: every new note has to link to at least one old one, and say *why*. [1]

Do that for a year and something odd happens. You stop retrieving notes and start following them. A note on margins leads to a note on maps, which leads to a note you had forgotten writing, which turns out to be the missing piece.

## Three rules

- One idea per note, in your own words.
- Link on purpose, with a sentence about how the ideas connect.
- Let clusters emerge rather than filing into folders first.

The idea is older than software [2]. A body of notes linked like this is a small network, with strong ties and, more usefully, weak ones [3], and you can read it the way you'd read any other network: by following the actors.`,
  },
  {
    id: 'sample0007',
    title: 'Walking as a way of knowing a city',
    pen_name: 'Anonymous',
    summary: 'Driving shows you a city’s plan. Walking shows you how it is actually used, at the speed where details become visible.',
    tags: ['cities', 'walking', 'attention'],
    created_at: '2026-10-01',
    body: `${NOTE}From a car, a city is a set of destinations joined by roads. On foot, the old figure of the flâneur [1] makes more sense. On foot, it turns into everything in between.

Walking is slow reading applied to streets. You notice which benches get used and which don't, where the pavement is worn, which shortcut everyone takes, where people stop to talk.

Nothing about this requires expertise. It requires time, and a willingness to go without a destination now and then. The city reveals itself in the margins, which is to say on the walk *between* places rather than at them.`,
  },
  {
    id: 'sample0008',
    title: 'Desire paths',
    pen_name: 'Tamsin Hale',
    summary: 'The muddy shortcut across the lawn is a vote. Paths worn by feet show what a design failed to anticipate.',
    tags: ['cities', 'design', 'agency'],
    created_at: '2026-10-06',
    body: `${NOTE}Planners draw paths. People walk the shortest route anyway, and the grass keeps the score. A **desire path** is the line worn into the ground where nobody meant there to be one. [1]

It is a nice illustration of objects and people acting on each other. The paved path is an instruction; the worn path is the answer. Some campuses wait a year before paving anything, then pave wherever the grass has died.

The lesson goes beyond lawns. Any designed thing (a form, a building, a website) gets a desire path eventually. The useful question is not how to stop it, but what it is telling you.`,
  },
  {
    id: 'sample0009',
    title: 'The street remembers',
    pen_name: 'Tamsin Hale',
    summary: 'Old tram lines under the asphalt, a shop sign painted over twice: cities keep traces of their earlier selves for anyone who walks slowly enough.',
    tags: ['cities', 'memory', 'walking'],
    created_at: '2026-10-12',
    body: `${NOTE}Cities forget less than they seem to. Walk slowly and the earlier versions show through: tram rails half-buried in asphalt, a faded *Dairy* above a phone shop, a kink in a road that once bent around a field.

These traces are a kind of archive that nobody curates, a palimpsest. [1] They survive because removing them costs more than leaving them alone.

Learning to read them is mostly learning to look up, and to ask *why is this here?* about things that seem merely odd. There is usually a story, and it usually connects to something still going on.`,
  },
  {
    id: 'sample0010',
    title: 'Infrastructure is what you notice when it breaks',
    pen_name: 'Lin',
    summary: 'Pipes, cables and standards are invisible until they fail. Breakdowns are the moments when hidden actors step forward.',
    tags: ['objects', 'cities', 'infrastructure'],
    created_at: '2026-10-19',
    body: `${NOTE}Nobody thinks about the water mains until the tap coughs. Infrastructure is defined almost by its invisibility: it works so well it disappears into the background of everything else.

Breakdowns reverse that. A power cut makes the grid visible; a cancelled train exposes the timetable, the signalling, the staffing rota and the decisions behind them.

For anyone tracing networks this is useful. If you want to see what holds a situation together, look at what happens when one part stops working. The actors who suddenly matter were there all along.`,
  },
  {
    id: 'sample0011',
    title: 'Writing in public, thinking in loops',
    pen_name: 'Wren',
    summary: 'Ideas don’t only flow forward. Publishing linked pieces shows how later writing changes how you read the earlier work.',
    tags: ['writing', 'networks', 'method'],
    created_at: '2026-10-25',
    body: `${NOTE}Writing gets described as a line: research, draft, publish, move on. In practice ideas loop. Something written this month changes what last year's piece meant.

Linking your pieces makes the loops visible. The dream of a desk where documents point to each other is old [1]; a few long links are enough to make any network small [2]. A note on notes points back to a method; the method, re-read, turns out to describe the notes. A map of your writing is allowed to have cycles, because thinking does.

This is why a body of work reads better as a network than as an archive. An archive is sorted by date; a network is sorted by what each piece *did* to the others.

So: follow the actors again. This time the actors are your own earlier ideas.`,
  },
  {
    id: 'sample0012',
    title: 'A small grammar of arrows',
    pen_name: 'Wren',
    summary: 'An arrow in a diagram can mean causes, precedes, contains or inspired. Pick one meaning and keep to it.',
    tags: ['maps', 'diagrams', 'method'],
    created_at: '2026-11-02',
    body: `${NOTE}Arrows are the most overloaded symbol in any diagram. The same little line can mean *causes*, *comes before*, *sends data to*, *is part of* or *was inspired by*, sometimes all in one figure.

A diagram becomes readable the moment its arrows mean one thing. Large network diagrams often leave that open [1]. On this site an arrow means **builds on**: the idea at the tail carries over into the piece at the head.

That single rule is enough to read the whole map. Follow arrows backwards for where an idea came from; follow them forwards for where it went.`,
  },
];

// [connected piece, piece that connects to it, note, kind] (see public/js/connections.js).
export const SAMPLE_FLOWS = [
  ['sample0001', 'sample0002', 'Once you follow actors, objects turn out to be among them.', 'builds_on'],
  ['sample0001', 'sample0003', 'A traced network is itself a drawing that makes an argument.', 'builds_on'],
  ['sample0003', 'sample0012', 'What a single line on a map is allowed to claim.', 'comment'],
  ['sample0003', 'sample0006', 'Linking notes is mapping your own thinking.', 'builds_on'],
  ['sample0002', 'sample0008', 'A paved path is an instruction; the worn path is the answer.', 'critique'],
  ['sample0002', 'sample0010', 'Objects act most visibly when they fail.', 'builds_on'],
  ['sample0004', 'sample0005', 'Slow reading leaves marks.', 'comment'],
  ['sample0005', 'sample0006', 'Margin notes, freed from the book, start linking up.', 'builds_on'],
  ['sample0004', 'sample0007', 'Slowness as a method moves from page to pavement.', 'builds_on'],
  ['sample0007', 'sample0008', null, 'related'],
  ['sample0007', 'sample0009', 'Walking slowly enough to read what the street kept.', 'builds_on'],
  ['sample0006', 'sample0011', 'Linked notes, published, start to loop.', 'builds_on'],
  ['sample0011', 'sample0001', 'Back to following the actors, this time your own ideas.', 'builds_on'],
];

// References (the sub-layer): well-known public pages, so the map shows how
// the layer works. Actor-network theory is shared by three pieces, "As We May
// Think" and the networks review by two each.
const ANT = { title: 'Actor–network theory', url: 'https://en.wikipedia.org/wiki/Actor%E2%80%93network_theory' };
const NEWMAN = { title: 'M. E. J. Newman, The structure and function of complex networks (2003)', url: 'https://arxiv.org/pdf/cond-mat/0303516' };
const BUSH = { title: 'Vannevar Bush, As We May Think (The Atlantic, 1945)', url: 'https://www.theatlantic.com/magazine/archive/1945/07/as-we-may-think/303881/' };

export const SAMPLE_REFERENCES = {
  sample0001: [{ ...ANT, note: 'The method in one sentence: follow the actors.' }],
  sample0002: [
    { title: 'Speed bump', url: 'https://en.wikipedia.org/wiki/Speed_bump' },
    { ...ANT, note: 'Non-humans as actors.' },
  ],
  sample0003: [{ ...ANT }, { ...NEWMAN, note: 'What large network drawings can and cannot show.' }],
  sample0004: [{ title: 'Simone Weil', url: 'https://en.wikipedia.org/wiki/Simone_Weil' }],
  sample0005: [{ title: 'Marginalia', url: 'https://en.wikipedia.org/wiki/Marginalia' }],
  sample0006: [
    { title: 'Zettelkasten', url: 'https://en.wikipedia.org/wiki/Zettelkasten' },
    { ...BUSH, note: 'The memex: documents that point to each other.' },
    { title: 'M. Granovetter, The Strength of Weak Ties (1973)', url: '10.1086/225469' },
  ],
  sample0007: [{ title: 'Flâneur', url: 'https://en.wikipedia.org/wiki/Fl%C3%A2neur' }],
  sample0008: [{ title: 'Desire path', url: 'https://en.wikipedia.org/wiki/Desire_path' }],
  sample0009: [{ title: 'Palimpsest', url: 'https://en.wikipedia.org/wiki/Palimpsest' }],
  sample0011: [
    { ...BUSH },
    { title: 'D. Watts & S. Strogatz, Collective dynamics of “small-world” networks (1998)', url: 'doi:10.1038/30918' },
  ],
  sample0012: [{ ...NEWMAN }],
};
