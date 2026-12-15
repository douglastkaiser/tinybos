import { localFrame, type LonLat, type ScenePoint } from '../../../../packages/geo/enu';
import type { Environment } from './environment';

const cornell = 'https://www.allaboutbirds.org/guide/';
const noaa = 'https://www.fisheries.noaa.gov/species/';
export const catalog = {
  gull: {
    name: 'American herring gull',
    latin: 'Larus smithsonianus',
    source: cornell + 'Herring_Gull/overview',
    marks: '56–66 cm · Pearl-gray wings, black tips and a red spot on the bill.',
    life: 'Year-round along wharves and islands. Soars and scavenges on the tide line.',
    fact: 'Chicks peck at the red spot to prompt a meal.',
  },
  eider: {
    name: 'Common eider',
    latin: 'Somateria mollissima',
    source: cornell + 'Common_Eider/overview',
    marks: '50–71 cm · A wedge-shaped head and black belly distinguish the white-backed drake.',
    life: 'Especially numerous in winter. Rafts dive beside rocky shores for shellfish.',
    fact: 'It swallows mussels whole and crushes the shells in its gizzard.',
  },
  goose: {
    name: 'Canada goose',
    latin: 'Branta canadensis',
    source: cornell + 'Canada_Goose/overview',
    marks: '76–110 cm · Long black neck with a white chin strap.',
    life: 'Resident around bays and ponds. Look for migrating Vs in spring and autumn.',
    fact: 'A young goose learns its migration route by following its parents.',
  },
  cormorant: {
    name: 'Double-crested cormorant',
    latin: 'Nannopterum auritum',
    source: cornell + 'Double-crested_Cormorant/overview',
    marks: '70–90 cm · Dark plumage, hooked bill and orange throat.',
    life: 'Common around island colonies from spring into fall. Pursues fish underwater.',
    fact: 'Its feathers let water in, reducing buoyancy during a dive.',
  },
  seal: {
    name: 'Harbor seal',
    latin: 'Phoca vitulina',
    source: noaa + 'harbor-seal',
    marks: 'Up to 1.8 m · Spotted coat, round head and short muzzle.',
    life: 'Often seen in the colder months. Fishes in sheltered channels and rests on ledges.',
    fact: 'Sensitive whiskers can trace the wake left by a passing fish.',
  },
  gray: {
    name: 'Gray seal',
    latin: 'Halichoerus grypus',
    source: noaa + 'gray-seal',
    marks: 'Up to 3 m · A long, straight nose gives adults a horse-like profile.',
    life: 'Year-round in Massachusetts, especially around the Cape. Forages off outer islands.',
    fact: 'Pups are born in a coat of white fur called lanugo.',
  },
  porpoise: {
    name: 'Harbor porpoise',
    latin: 'Phocoena phocoena',
    source: noaa + 'harbor-porpoise',
    marks: '1.4–1.9 m · Blunt snout and a small triangular dorsal fin.',
    life: 'Small groups roll quietly through coastal waters, particularly on spring and fall passage.',
    fact: 'Its teeth are shaped like tiny spades, unlike the cones of most dolphins.',
  },
  humpback: {
    name: 'Humpback whale',
    latin: 'Megaptera novaeangliae',
    source: noaa + 'humpback-whale',
    marks: '12–18 m · Long white flippers and scalloped flukes.',
    life: 'Spring through fall on Massachusetts Bay feeding grounds. Dives after schooling fish.',
    fact: 'Researchers recognize individuals by the patterns beneath their tails.',
  },
  right: {
    name: 'North Atlantic right whale',
    latin: 'Eubalaena glacialis',
    source: noaa + 'north-atlantic-right-whale',
    marks: 'Up to 16 m · No dorsal fin. Pale callosities on a huge head and a split blow.',
    life: 'Endangered · A winter and spring visitor to Massachusetts waters. Skims for copepods.',
    fact: 'The pale patches get their color from colonies of tiny crustaceans.',
  },
};

export type Species = keyof typeof catalog;
type Site = {
  kind: Species | 'sail';
  center: LonLat;
  radius: number;
  speed: number;
  group: [number, number];
  peak: number;
  seasons: number[];
};
// Relative weights at mid-month, January first. Only model a small part of a raft or flock.
export const sites: Site[] = [
  {
    kind: 'gull',
    center: [-71.0301, 42.35245],
    radius: 175,
    speed: 10,
    group: [3, 6],
    peak: 1,
    seasons: Array(12).fill(1),
  },
  {
    kind: 'gull',
    center: [-70.984, 42.354],
    radius: 160,
    speed: 8,
    group: [2, 4],
    peak: 0.84,
    seasons: Array(12).fill(1),
  },
  {
    kind: 'eider',
    center: [-71.015, 42.344],
    radius: 65,
    speed: 0.8,
    group: [4, 8],
    peak: 0.87,
    seasons: [1, 1, 0.9, 0.5, 0.2, 0.08, 0.06, 0.1, 0.2, 0.6, 0.9, 1],
  },
  {
    kind: 'goose',
    center: [-70.977, 42.342],
    radius: 310,
    speed: 16,
    group: [5, 9],
    peak: 0.52,
    seasons: [0.04, 0.2, 1, 0.65, 0.08, 0.02, 0.02, 0.06, 0.4, 1, 0.85, 0.17],
  },
  {
    kind: 'cormorant',
    center: [-70.99, 42.35],
    radius: 90,
    speed: 1,
    group: [2, 5],
    peak: 0.8,
    seasons: [0.02, 0.03, 0.35, 0.85, 1, 1, 1, 1, 0.9, 0.7, 0.25, 0.04],
  },
  {
    kind: 'seal',
    center: [-71.024, 42.352],
    radius: 85,
    speed: 1.4,
    group: [1, 2],
    peak: 0.53,
    seasons: [1, 1, 0.9, 0.7, 0.3, 0.14, 0.1, 0.1, 0.3, 0.65, 0.9, 1],
  },
  {
    kind: 'gray',
    center: [-70.941, 42.343],
    radius: 110,
    speed: 1.6,
    group: [1, 2],
    peak: 0.16,
    seasons: [1, 1, 0.9, 0.8, 0.8, 0.7, 0.7, 0.7, 0.8, 0.9, 1, 1],
  },
  {
    kind: 'porpoise',
    center: [-70.928, 42.35],
    radius: 205,
    speed: 3,
    group: [2, 4],
    peak: 0.09,
    seasons: [0.3, 0.4, 0.75, 1, 0.75, 0.4, 0.25, 0.3, 0.7, 1, 0.85, 0.5],
  },
  {
    kind: 'humpback',
    center: [-70.902, 42.36],
    radius: 330,
    speed: 2.4,
    group: [1, 2],
    peak: 0.023,
    seasons: [0, 0, 0.05, 0.35, 0.8, 1, 1, 1, 0.85, 0.55, 0.15, 0],
  },
  {
    kind: 'right',
    center: [-70.89, 42.345],
    radius: 320,
    speed: 1.2,
    group: [1, 1],
    peak: 0.004,
    seasons: [0.3, 0.55, 1, 1, 0.45, 0, 0, 0, 0, 0, 0, 0.1],
  },
  {
    kind: 'sail',
    center: [-71.003, 42.341],
    radius: 190,
    speed: 4,
    group: [1, 1],
    peak: 0.86,
    seasons: [0, 0, 0.02, 0.2, 0.7, 1, 1, 1, 0.85, 0.35, 0.04, 0],
  },
];

const date = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});
export function season(at: number) {
  const [month, day, year] = date.format(at).split('/').map(Number);
  return month - 1 + (day - 1) / new Date(Date.UTC(year, month, 0)).getUTCDate() - 0.5;
}
export function weight(site: Site, month: number) {
  const i = Math.floor(month),
    t = month - i;
  const a = site.seasons[(i + 12) % 12],
    b = site.seasons[(i + 13) % 12];
  return a + (b - a) * t * t * (3 - 2 * t);
}
function random(seed: number) {
  let x = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}
export type Encounter = Site & { id: string; base: ScenePoint; count: number; featured: boolean; phase: number };
export function encounters(origin: LonLat, at: number, env: Environment, preview?: string | null) {
  const project = localFrame(origin),
    month = season(at);
  return sites.flatMap((site, index): Encounter[] => {
    const offset = index * 379;
    const seed = Math.floor((at / 1000 + offset) / 1800) * 97 + index;
    const visibility =
      env.daylight * (1 - 0.65 * env.haze) * (1 - env.wind * (site.kind === 'sail' ? 0.95 : 0.25));
    if (
      preview === 'off' ||
      (preview !== 'all' && preview !== site.kind && random(seed) >= site.peak * weight(site, month) * visibility)
    )
      return [];
    const [min, max] = site.group;
    return [
      {
        ...site,
        id: 'nature-' + index,
        base: project(site.center),
        count: min + Math.floor(random(seed + 31) * (max - min + 1)),
        featured: preview === site.kind,
        phase: preview === site.kind ? 0.2 : random(seed + 59) * Math.PI * 2,
      },
    ];
  });
}

export function pose(site: Encounter, member: number, seconds: number) {
  const { kind, radius, speed, phase, base } = site;
  const goose = kind === 'goose',
    flying = goose || kind === 'gull';
  const whale = kind === 'right' || kind === 'humpback';
  const row = Math.ceil(member / 2);
  // Seals pause at the surface. Cormorants make a short low flight every fourth dive cycle.
  const seal = kind === 'seal' || kind === 'gray';
  const beat = (seconds / 42 + phase / 7 + member * 0.17) * 2 * Math.PI;
  const rest = seal ? 6.6 * Math.sin(beat - Math.PI * 0.5) : 0;
  const run = kind === 'cormorant' ? (seconds + (phase / 7) * 25 + member * 0.17 * 25) % 100 : 0;
  const takeoff = run < 12 ? Math.sin((Math.PI * run) / 12) ** 2 : 0;
  const sprint =
    kind === 'cormorant'
      ? Math.floor((seconds + (phase / 7) * 25 + member * 0.17 * 25) / 100) * 72 +
        6 * Math.min(12, run) -
        (36 / Math.PI) * Math.sin((Math.PI * Math.min(12, run)) / 6)
      : 0;
  const angle = phase + ((seconds - rest) * speed + sprint) / radius - (row * (goose ? 28 : 19)) / radius;
  const r = radius + (member % 2 ? 1 : -1) * row * (goose ? 23 : 14);
  const period = whale ? 72 : kind === 'porpoise' ? 8 : kind === 'seal' || kind === 'gray' ? 42 : 25;
  const cycle = (seconds / period + phase / 7 + member * 0.17) % 1;
  const dive = flying || kind === 'sail' ? 0 : Math.max(0, Math.min(1, (cycle - 0.52) * 10, (1 - cycle) * 10));
  const height = flying ? (goose ? 95 : 45) + 5 * Math.sin(angle * 3 + member) : 19 * takeoff;
  const position: ScenePoint = [
    base[0] + r * Math.sin(angle),
    -5.3 + height - 22 * dive,
    base[2] + r * 0.72 * Math.cos(angle),
  ];
  return {
    position,
    heading: Math.atan2(Math.cos(angle), -0.72 * Math.sin(angle)),
    dive,
    takeoff,
    wing:
      takeoff > 0
        ? Math.sin(seconds * 13) * 0.6
        : flying && Math.sin(seconds * 0.7 + member) > 0.08
          ? Math.sin(seconds * 10 + member) * 0.52
          : 0.09,
    blow: whale && cycle < 0.075 ? Math.sin((Math.PI * cycle) / 0.075) : 0,
    fluke: whale && cycle > 0.46 && cycle < 0.61 ? Math.sin((Math.PI * (cycle - 0.46)) / 0.15) : 0,
  };
}
