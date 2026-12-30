export interface TapEntry {
  tapNumber?: number;
  tapLabel?: string;
  name: string;
  batchNumber?: string;
  style: string;
  bjcpCode?: string;
  abv?: number;
  ibu?: number;
  og?: number;
  fg?: number;
  srm: number;
  kegRemainingPercent?: number;
  servingTemp?: string;
  glassware?: string;
  tastingNotes?: string;
  postSlug?: string;
}

export interface FermenterEntry {
  vessel?: string;
  name: string;
  batchNumber?: string;
  style: string;
  stage: string;
  dayInFermenter?: number;
  plannedTotalDays?: number;
  currentGravity?: number;
  targetFg?: number;
  currentTemp?: string;
  yeastStrain?: string;
  srm: number;
  statusNote?: string;
  postSlug?: string;
}

export interface UpcomingEntry {
  name: string;
  style: string;
  srm: number;
  notes?: string;
  postSlug?: string;
}

export const ACTIVE_TAPS: TapEntry[] = [
  {
    tapNumber: 1,
    tapLabel: 'ON TAP',
    name: 'Cherry Stout',
    style: 'Fruit Stout',
    bjcpCode: '',
    srm: 43.5,
    tastingNotes: 'A roasty stout with the tang of cherries at the back. Easy drinking',
    postSlug: 'cherry-stout',
  },
];

export const ACTIVE_FERMENTERS: FermenterEntry[] = [
  // Currently empty — add an entry here when a batch is in the fermenter
  {
    tapNumber: 2,
    tapLabel: 'FERMENTING',
    name: 'Cider',
    style: 'Ross on Wye OneJuice',
    bjcpCode: '',
    srm: ,
    tastingNotes: 'Split batch, some wild, some with CML Cider yeast',
    postSlug: 'cider-onejuice',
  },
];

export const UPCOMING_BREWS: UpcomingEntry[] = [
  {
    name: 'Hoppy Lager',
    style: 'Whirlpooled and Dry Hopped Lager',
    srm: 5.2,
    notes: 'Planned upcoming brew',
  },
];
