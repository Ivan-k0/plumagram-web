import {pickNextChannel} from '@/plumagram/nextChannelPick';

const d = (peerId: number, unread: number, broadcast = true) => ({peerId: peerId as PeerId, unread, broadcast});

describe('PlumaGram: the next channel', () => {
  test('the first unread channel after this one, in the list\'s order', () => {
    expect(pickNextChannel([d(-1, 3), d(-2, 0), d(-3, 0), d(-4, 5), d(-5, 1)], -2 as PeerId)).toBe(-4);
  });

  test('past the end of the list, from its top', () => {
    expect(pickNextChannel([d(-1, 3), d(-2, 0), d(-3, 0)], -3 as PeerId)).toBe(-1);
  });

  test('groups, read channels and this one are not it', () => {
    expect(pickNextChannel([d(-1, 9, false), d(-2, 4), d(-3, 0)], -2 as PeerId)).toBeUndefined();
  });

  test('a channel not in the list starts from the top', () => {
    expect(pickNextChannel([d(-1, 0), d(-2, 2)], -9 as PeerId)).toBe(-2);
  });
});
