import {matchChannel, nextShelfColor, orderChannels, SHELF_COLORS, sortKey, tickedFirst} from '@/plumagram/gazetaShelves';

const channels = [
  {id: '1', title: '🇺🇦 Новини', username: 'novyny', subscribers: 10},
  {id: '2', title: 'Арт', subscribers: 500},
  {id: '3', title: '«Бета»', username: 'beta_news', subscribers: 50}
];

describe('PlumaGram: Gazeta collections', () => {
  test('flags, emoji and quotes in front of a name do not count', () => {
    expect(sortKey('🇺🇦 Новини')).toBe('новини');
    expect(sortKey('«Бета»')).toBe('бета»');
  });

  test('the orders', () => {
    expect(orderChannels(channels, 'chats').map((c) => c.id)).toEqual(['1', '2', '3']);
    expect(orderChannels(channels, 'name').map((c) => c.id)).toEqual(['2', '3', '1']);
    expect(orderChannels(channels, 'subscribers').map((c) => c.id)).toEqual(['2', '3', '1']);
  });

  test('a channel is found by name or @username', () => {
    expect(channels.filter((c) => matchChannel(c, 'нов')).map((c) => c.id)).toEqual(['1']);
    expect(channels.filter((c) => matchChannel(c, '@beta')).map((c) => c.id)).toEqual(['3']);
    expect(channels.filter((c) => matchChannel(c, ' ')).length).toBe(3);
  });

  test('the ticked first, each part in its order', () => {
    expect(tickedFirst([1, 2, 3, 4], (n) => n % 2 === 0)).toEqual([2, 4, 1, 3]);
  });

  test('a new collection takes the first colour no other has', () => {
    expect(nextShelfColor([])).toBe(SHELF_COLORS[0]);
    expect(nextShelfColor([{id: 'a', name: 'A', color: SHELF_COLORS[0], channels: []}])).toBe(SHELF_COLORS[1]);
  });
});
