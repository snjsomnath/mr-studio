// Phones' animals and fun names (#339): every phone that joins is "Sunny Fox" or "Brave Owl",
// on its colour, until the visitor gives it a name of their own.
import { ANIMAL_EMOJI } from '@mrstudio/sdk';
import type { Participant } from '@mrstudio/sdk';
import { t } from '../shared/i18n.ts';

/** The host's animals (AVATARS in mrs-host hub/mod.rs), each with its picture and its name. */
export const ANIMALS: Record<string, { emoji: string; name: string }> = Object.fromEntries(
  Object.entries(ANIMAL_EMOJI).map(([id, emoji]) => [id, { emoji, name: id.replace(/^./, (c) => c.toUpperCase()) }]),
);

/** The host's moods (MOODS in mrs-host hub/mod.rs). */
const MOODS: Record<string, string> = {
  curious: 'Curious',
  cosmic: 'Cosmic',
  sunny: 'Sunny',
  merry: 'Merry',
  brave: 'Brave',
  gentle: 'Gentle',
  lucky: 'Lucky',
  swift: 'Swift',
};

type Who = Pick<Participant, 'slot'> & Partial<Pick<Participant, 'avatar' | 'mood' | 'name'>>;

/** The phone's picture: its animal, or its number for a host that gives none. */
export function avatarOf(p: Who): string {
  return (p.avatar && ANIMALS[p.avatar]?.emoji) || String(p.slot + 1);
}

/** What to call the phone: the visitor's own name, else the fun name in the visitor's language. */
export function nameOf(p: Who): string {
  if (p.name) return p.name;
  const animal = p.avatar && ANIMALS[p.avatar];
  const mood = p.mood && MOODS[p.mood];
  if (!animal) return t('Phone {n}', { n: p.slot + 1 });
  return mood ? `${t(mood)} ${t(animal.name)}` : t(animal.name);
}
