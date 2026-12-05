// Ready-made feeds (#833): everything provider-specific about a feed in one place, so the rest
// of events on the table (#819) stays generic. A preset is the Sources connection to add, the
// feed's reading (address, paging, how often), its category map, the credit the provider asks
// for, and the effect each group gets in a new layer. Field mapping is left to the guesser,
// which reads these shapes without help (feed-map.ts). Image fields are never read: a feed's
// photos are not fetched, cached or shown.

import type { CustomLayer, SiteFeed } from './types.ts';
import type { FeedGroup } from './feed-groups.ts';

export interface FeedPreset {
  id: string;
  /** What Sources and the Data feed dialog call it. */
  name: string;
  purpose: string;
  /** The Sources connection it reads through: open, no key. */
  source: { id: string; name: string; url: string };
  /** The feed as site.json keeps it, without `source` (the connection's id). */
  feed: Omit<SiteFeed, 'source'>;
  /** The feed's name on a table that has none yet. */
  dataset: string;
  /** The effect each group plays (#830), by group name. */
  effects: Record<string, string>;
  /** Where the provider's terms are. */
  terms: string;
}

const GBG_GROUPS: FeedGroup[] = [
  // Christmas only in its season; out of season its events fall to their next group.
  { name: 'Christmas', colour: '@warning', season: '11-15/01-06', match: ['Julmys', 'Christmas', 'Jul', 'Julmarknad', 'Christmas markets', 'Advent', 'Lucia'] },
  { name: 'Music & stage', colour: '@cat2', match: ['Music & concerts', 'Music', 'Concerts', 'Theatre & performing arts', 'Theatre', 'Performing arts', 'Film', 'Musik', 'Konserter', 'Musik & konserter', 'Teater', 'Scenkonst', 'Teater & scenkonst', 'Stand-up', 'Dance', 'Dans', 'Opera', 'Nightlife', 'Nöjesliv'] },
  { name: 'Art & exhibitions', colour: '@cat3', match: ['Arts & culture', 'Art', 'Exhibitions', 'Museums', 'Design', 'Konst', 'Kultur', 'Konst & kultur', 'Utställningar', 'Museer'] },
  { name: 'Sport & outdoors', colour: '@cat1', match: ['Sports events', 'Sports', 'Sport', 'Nature & activities', 'Parks', 'Archipelago', 'Idrottsevenemang', 'Natur & aktiviteter', 'Parker', 'Skärgård'] },
  { name: 'Markets & festivals', colour: '@cat7', match: ['Markets', 'Festivals', 'Fairs', 'Shopping', 'Marknader', 'Festivaler', 'Mässor', 'Food & drink', 'Mat & dryck'] },
  { name: 'Sights & tours', colour: '@cat4', match: ['Sightseeing & boat tours', 'Sights & attractions', 'Sightseeing', 'Guided tours', 'Sevärdheter', 'Stadsvandringar', 'Guidade turer'] },
];

export const FEED_PRESETS: readonly FeedPreset[] = [
  {
    id: 'goteborg-co',
    name: 'Göteborg & Co events',
    purpose: 'What is on in Göteborg, from goteborg.com: concerts, exhibitions, Christmas markets, sport and tours. Open, no key.',
    source: { id: 'goteborg-co', name: 'Göteborg & Co events', url: 'https://api.goteborg.com' },
    feed: {
      name: 'Göteborg & Co events',
      path: '/v1/events?lang=en&order_by=eventdate',
      list: 'events',
      pages: { by: 'page', param: 'page', size_param: 'per_page', size: 100, max: 20 },
      every_min: 60,
      preset: 'goteborg-co',
      groups: GBG_GROUPS,
      other_group: 'Other',
      other_colour: '@neutral',
      credit: 'Source: goteborg.com/Göteborg & Co',
    },
    dataset: 'goteborg-events',
    effects: {
      Christmas: 'snow',
      'Music & stage': 'light-cones',
      'Art & exhibitions': 'paint',
      'Sport & outdoors': 'crowd-wave',
      'Markets & festivals': 'festoon',
      'Sights & tours': 'tours',
      Other: 'festoon',
    },
    terms: 'https://www.goteborg.com/en/open-api',
  },
];

/** A preset by its id, or the one whose address a source has. */
export function feedPreset(id: string | undefined, url?: string): FeedPreset | undefined {
  const host = (u: string) => {
    try {
      return new URL(u).host;
    } catch {
      return '';
    }
  };
  return FEED_PRESETS.find((p) => p.id === id) ?? (url ? FEED_PRESETS.find((p) => host(p.source.url) === host(url)) : undefined);
}

/**
 * A layer for a feed of events (#833): dots coloured by group and spaced out where several share a
 * spot (#827), shown while each is on through the next seven days (#828), each group with its
 * effect (#830). Events up to 500 m off the table show at its edge, pointing their way (#834). Phones, the controller and the TV get What's on (#832) and the credit (#831).
 */
export function eventsLayer(dataset: string, name: string, effects: Record<string, string> = {}): CustomLayer {
  return {
    name: name.slice(0, 40),
    icon: 'sparkle',
    category: 'analysis',
    enter: 'fade',
    data: [{ id: 'events', dataset }],
    look: [{ id: 'look', block: 'points', data: 'events', props: { color: { by: 'group', kind: 'category' }, radius_mm: 5, glow: 0.5, spread: true, edge_m: 500 } }],
    motion: [
      { id: 'look-time', block: 'timeline', on: 'look', props: { column: 'start', end_column: 'end', period: 'next7' } },
      { id: 'look-place', block: 'place', on: 'look', props: { motion: 'event-mix', effects, effects_by: 'group', colours: 'category', streets: 'streets', buildings: 'buildings' } },
    ],
  } as CustomLayer;
}
