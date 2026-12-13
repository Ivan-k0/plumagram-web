import {countReaction, sortByUsage} from '@/plumagram/reactionUsage';
import type {Reaction} from '@layer';

const emoji = (emoticon: string): Reaction => ({_: 'reactionEmoji', emoticon});

describe('PlumaGram: reactions by use', () => {
  beforeEach(() => localStorage.clear());

  test('nothing counted — the order stays', () => {
    const reactions = [emoji('👍'), emoji('❤'), emoji('🔥')];
    expect(sortByUsage(reactions)).toEqual(reactions);
  });

  test('the more used go first, the rest keep their order', () => {
    countReaction(emoji('🔥'));
    countReaction(emoji('🔥'));
    countReaction(emoji('❤'));
    const sorted = sortByUsage([emoji('👍'), emoji('❤'), emoji('😂'), emoji('🔥')]);
    expect(sorted.map((r) => (r as Reaction.reactionEmoji).emoticon)).toEqual(['🔥', '❤', '👍', '😂']);
  });

  test('custom emoji count apart from emoji', () => {
    const custom: Reaction = {_: 'reactionCustomEmoji', document_id: '42'};
    countReaction(custom);
    expect(sortByUsage([emoji('👍'), custom])[0]).toBe(custom);
  });
});
