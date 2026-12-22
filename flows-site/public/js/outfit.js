// The shepherd's outfit: a hat and clothes, chosen in the shepherd panel.
// Shared by the server (which checks what it stores) and the browser.

export const HATS = [
  { id: 'straw', label: 'Straw hat' },
  { id: 'felt', label: 'Felt hat' },
  { id: 'cap', label: 'Flat cap' },
  { id: 'beanie', label: 'Woolly hat' },
  { id: 'none', label: 'No hat' },
];

export const COLOURS = [
  { id: 'wheat', label: 'Wheat', hex: '#d9b45c' },
  { id: 'russet', label: 'Russet', hex: '#a9512f' },
  { id: 'moss', label: 'Moss', hex: '#5f8034' },
  { id: 'loch', label: 'Loch blue', hex: '#3f6f9f' },
  { id: 'heather', label: 'Heather', hex: '#8b5f9f' },
  { id: 'slate', label: 'Slate', hex: '#535d69' },
  { id: 'cream', label: 'Cream', hex: '#efe4c8' },
  { id: 'peat', label: 'Peat', hex: '#5b3e2c' },
];

/** The parts that can be coloured, in the order the panel offers them. */
export const PARTS = [
  { id: 'hatColour', label: 'Hat' },
  { id: 'tunic', label: 'Tunic' },
  { id: 'cloak', label: 'Cloak' },
];

export const DEFAULT_OUTFIT = { hat: 'straw', hatColour: 'wheat', tunic: 'russet', cloak: 'moss' };

const hatIds = new Set(HATS.map((h) => h.id));
const colourIds = new Set(COLOURS.map((c) => c.id));

/** A complete, valid outfit from anything: unknown values fall back to the defaults. */
export function cleanOutfit(input) {
  const o = input && typeof input === 'object' ? input : {};
  return {
    hat: hatIds.has(o.hat) ? o.hat : DEFAULT_OUTFIT.hat,
    hatColour: colourIds.has(o.hatColour) ? o.hatColour : DEFAULT_OUTFIT.hatColour,
    tunic: colourIds.has(o.tunic) ? o.tunic : DEFAULT_OUTFIT.tunic,
    cloak: colourIds.has(o.cloak) ? o.cloak : DEFAULT_OUTFIT.cloak,
  };
}

export const colourHex = (id) => (COLOURS.find((c) => c.id === id) || COLOURS[0]).hex;
