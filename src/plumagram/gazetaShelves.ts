/*
 * PlumaGram — «Газета»'s data without the drawing: own collections of channels («Подборки»), the order of the
 * channels' list and the search over it, as in the Android app.
 */

export type GazetaShelf = {id: string, name: string, color: string, channels: string[]};
export type GazetaOrder = 'chats' | 'name' | 'subscribers';

/** The collections' colours, in the app's order: a new one takes the first no collection has yet */
export const SHELF_COLORS = ['#5fa8ff', '#5fd38a', '#f2c14e', '#ff8a5c', '#e86b9a', '#9b8cff', '#4fd1c5', '#c9a26b'];

export function nextShelfColor(shelves: GazetaShelf[]) {
  return SHELF_COLORS.find((color) => !shelves.some((shelf) => shelf.color === color)) ||
    SHELF_COLORS[shelves.length % SHELF_COLORS.length];
}

export type ChannelEntry = {id: string, title: string, username?: string, subscribers?: number};

/** A name without the flags, emoji and marks in front: «🇺🇦 Новости» is sorted under «Н» */
export function sortKey(title: string) {
  return (title || '').replace(/^[^\p{L}\p{N}]+/u, '').toLocaleLowerCase();
}

/** The channels in the chosen order; «как в списке чатов» is the order they came in */
export function orderChannels<T extends ChannelEntry>(channels: T[], order: GazetaOrder): T[] {
  if(order === 'chats') return channels.slice();
  return channels
  .map((channel, idx) => ({channel, idx}))
  .sort((a, b) => {
    const diff = order === 'name' ?
      sortKey(a.channel.title).localeCompare(sortKey(b.channel.title)) :
      (b.channel.subscribers || 0) - (a.channel.subscribers || 0);
    return diff || a.idx - b.idx;
  })
  .map(({channel}) => channel);
}

/** «Найти канал»: by its name or its @username, any part of either */
export function matchChannel(channel: ChannelEntry, query: string) {
  const q = query.trim().replace(/^@/, '').toLocaleLowerCase();
  if(!q) return true;
  return (channel.title || '').toLocaleLowerCase().includes(q) || (channel.username || '').toLocaleLowerCase().includes(q);
}

/** The ticked first, each part keeping the order it had */
export function tickedFirst<T>(items: T[], isTicked: (item: T) => boolean): T[] {
  return [...items.filter(isTicked), ...items.filter((item) => !isTicked(item))];
}
