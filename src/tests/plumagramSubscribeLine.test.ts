import {withoutSubscribeLine} from '@/plumagram/subscribeLine';
import type {Chat, MessageEntity} from '@layer';

const channel = {_: 'channel', id: 1, username: 'news'} as any as Chat;

function link(text: string, part: string, url?: string): MessageEntity {
  const offset = text.lastIndexOf(part);
  return url ?
    {_: 'messageEntityTextUrl', offset, length: part.length, url} :
    {_: 'messageEntityUrl', offset, length: part.length};
}

describe('PlumaGram: the «Подписаться» line', () => {
  test('a last line linking to the channel itself goes', () => {
    const text = 'Новости дня\n\n👉 Подписаться';
    const shown = withoutSubscribeLine(text, [link(text, 'Подписаться', 'https://t.me/news')], channel);
    expect(shown.text).toBe('Новости дня');
    expect(shown.entities).toEqual([]);
  });

  test('a mention of the channel goes too', () => {
    const text = 'Пост\n@news';
    expect(withoutSubscribeLine(text, [{_: 'messageEntityMention', offset: 5, length: 5}], channel).text).toBe('Пост');
  });

  test('a link to another channel stays', () => {
    const text = 'Пост\nПодписаться';
    expect(withoutSubscribeLine(text, [link(text, 'Подписаться', 'https://t.me/other')], channel).text).toBe(text);
  });

  test('words besides the link keep the line', () => {
    const text = 'Пост\nНаш канал: Подписаться';
    expect(withoutSubscribeLine(text, [link(text, 'Подписаться', 'https://t.me/news')], channel).text).toBe(text);
  });

  test('a post that is only the link stays', () => {
    const text = 'Подписаться';
    expect(withoutSubscribeLine(text, [link(text, 'Подписаться', 'https://t.me/news')], channel).text).toBe(text);
  });

  test('entities before the cut are kept, ones running into it are trimmed', () => {
    const text = 'Жирный текст\nПодписаться';
    const bold: MessageEntity = {_: 'messageEntityBold', offset: 0, length: text.length};
    const shown = withoutSubscribeLine(text, [bold, link(text, 'Подписаться', 'https://news.t.me')], channel);
    expect(shown.text).toBe('Жирный текст');
    expect(shown.entities).toEqual([{...bold, length: 12}]);
  });
});
