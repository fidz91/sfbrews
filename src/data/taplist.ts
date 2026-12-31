kiexport interface TaplistItem {
  /** Beer or cider name */
  name: string;
  /** Short description shown under the name */
  description?: string;
  /** Colour swatch: SRM number (e.g. 5.2, 43.5), word ('Straw', 'Gold', 'Amber', 'Copper', 'Red', 'Brown', 'Dark', 'Black'), or hex ('#FBB123') */
  colour?: string | number;
  /** ABV percentage (e.g. 5.5 for 5.5%) — optional */
  percent?: number;
  /** Optional post filename in `src/content/posts/` (without `.md`) */
  postSlug?: string;
}

export const ACTIVE_TAPS: TaplistItem[] = [
  {
    name: 'Cherry Stout',
    description: 'A roasty stout with the tang of cherries at the back. Easy drinking.',
    colour: 43.5,
    percent: 5.5,
    postSlug: 'christmas-black-forest-stout',
  },
];

export const ACTIVE_FERMENTERS: TaplistItem[] = [
  {
    name: 'Cider',
    description: 'Ross on Wye OneJuice — split batch, some wild, some with CML Cider yeast.',
    colour: 'SandyBrown',
    postSlug: 'cider-onejuice',
  },
];

export const UPCOMING_BREWS: TaplistItem[] = [
  {
    name: 'Hoppy Lager',
    description: 'Whirlpooled and dry hopped lager.',
    colour: 5.2,
  },
];
