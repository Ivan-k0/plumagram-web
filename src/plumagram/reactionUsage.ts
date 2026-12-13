/*
 * PlumaGram — «Быстрые реакции по частоте», as in the Android app: the reactions one puts more often stand first in
 * the message's reaction strip; the order follows by itself as they are used. Counted in this browser.
 */

import type {Reaction} from '@layer';

const STORAGE_KEY = 'plumagram:reaction-usage';
const MAX_KINDS = 64;

function keyOf(reaction: Reaction) {
  if(reaction?._ === 'reactionEmoji') return 'e' + reaction.emoticon;
  if(reaction?._ === 'reactionCustomEmoji') return 'c' + reaction.document_id;
}

function load(): {[key: string]: number} {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch(err) {
    return {};
  }
}

/** A reaction was put: it counts */
export function countReaction(reaction: Reaction) {
  const key = keyOf(reaction);
  if(!key) return;
  const usage = load();
  usage[key] = (usage[key] || 0) + 1;
  // * only the most used kinds are kept
  const kept = Object.entries(usage).sort((a, b) => b[1] - a[1]).slice(0, MAX_KINDS);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch(err) {}
}

/** The reactions with the more used first; the rest keep their order */
export function sortByUsage<T extends Reaction>(reactions: T[]): T[] {
  const usage = load();
  return reactions
  .map((reaction, idx) => ({reaction, idx, count: usage[keyOf(reaction)] || 0}))
  .sort((a, b) => (b.count - a.count) || (a.idx - b.idx))
  .map(({reaction}) => reaction);
}
