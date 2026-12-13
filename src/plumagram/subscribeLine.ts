/*
 * PlumaGram — the «Подписаться» line channels add under every post, left out as in the Android app: in the channel
 * and in «Газета». Only what is drawn: copying, forwarding and translating take the whole text.
 */

import type {Chat, MessageEntity} from '@layer';

/** The channel's own usernames, lower case */
function channelUsernames(channel: Chat) {
  const names = [(channel as any).username, ...((channel as any).usernames || []).filter((u: any) => u.pFlags?.active).map((u: any) => u.username)];
  return new Set(names.filter(Boolean).map((name: string) => name.toLowerCase()));
}

/** Which username a link or a mention leads to (t.me/name, name.t.me, tg://resolve?domain=name, @name) */
function linkUsername(target: string) {
  const t = target.trim();
  if(t.startsWith('@')) return t.slice(1).toLowerCase();
  try {
    const url = new URL(t.includes('://') ? t : 'https://' + t);
    const host = url.hostname.toLowerCase();
    if(url.protocol === 'tg:') return url.searchParams.get('domain')?.toLowerCase();
    if(['t.me', 'www.t.me', 'telegram.me', 'telegram.dog'].includes(host)) return url.pathname.split('/')[1]?.toLowerCase();
    if(host.endsWith('.t.me')) return host.slice(0, -'.t.me'.length);
  } catch(err) {}
}

/**
 * The «Подписаться» line channels add under every post, left out — as the channel itself shows it in the app:
 * only the last line, only when it is one link (with emoji or punctuation) and the link leads to this channel
 */
export function withoutSubscribeLine(text: string, entities: MessageEntity[] = [], channel: Chat): {text: string, entities: MessageEntity[]} {
  const keep = {text, entities};
  let end = text.length;
  while(end > 0 && /\s/.test(text[end - 1])) end--;
  const lineStart = text.lastIndexOf('\n', end - 1) + 1;
  if(lineStart <= 0) return keep; // the link is the whole post: kept

  const usernames = channelUsernames(channel);
  if(!usernames.size) return keep;
  const covered = new Array(end - lineStart).fill(false);
  let ownLink = false;
  for(const entity of entities) {
    const from = Math.max(entity.offset, lineStart), to = Math.min(entity.offset + entity.length, end);
    if(from >= to) continue;
    const target = entity._ === 'messageEntityTextUrl' ? entity.url :
      entity._ === 'messageEntityUrl' || entity._ === 'messageEntityMention' ? text.slice(entity.offset, entity.offset + entity.length) :
      undefined;
    if(target === undefined) continue; // formatting is fine
    if(!usernames.has(linkUsername(target))) return keep; // a link elsewhere: real content
    ownLink = true;
    for(let i = from; i < to; ++i) covered[i - lineStart] = true;
  }
  if(!ownLink) return keep;
  for(let i = lineStart; i < end; ++i) {
    if(!covered[i - lineStart] && /[\p{L}\p{N}]/u.test(text[i])) return keep;
  }

  let cut = lineStart;
  while(cut > 0 && /\s/.test(text[cut - 1])) cut--;
  if(!cut) return keep;
  return {
    text: text.slice(0, cut),
    entities: entities.filter((entity) => entity.offset < cut).map((entity) => ({...entity, length: Math.min(entity.length, cut - entity.offset)}))
  };
}
