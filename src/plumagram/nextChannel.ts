/*
 * PlumaGram — the next channel at the end of a channel, as in the Android app («Свайп к следующему каналу»): read to
 * the very end of a channel, a card under its last post says «↓ Дальше: …» — a click (or Enter) opens the next
 * channel with unread posts, in the chat list's order. A pull there, a card and a click here.
 */

import rootScope from '@lib/rootScope';
import apiManagerProxy from '@lib/apiManagerProxy';
import {bindManagersToSession} from '@lib/accounts/bindManagersToAccount';
import {plumaSettings, pt} from '@/plumagram/settings';
import type {Dialog} from '@layer';
import {pickNextChannel} from '@/plumagram/nextChannelPick';

const CARD_CLASS = 'pg-next-channel';

async function findNextChannel(peerId: PeerId) {
  const managers = bindManagersToSession(rootScope.managers);
  const {dialogs} = await managers.dialogsStorage.getDialogs({filterId: 0, limit: 200, skipMigrated: true});
  return pickNextChannel((dialogs as Dialog[]).filter((dialog) => dialog?._ === 'dialog').map((dialog) => {
    const chat = apiManagerProxy.getChat(dialog.peerId.toChatId());
    return {
      peerId: dialog.peerId,
      unread: dialog.unread_count || (dialog.pFlags?.unread_mark ? 1 : 0),
      broadcast: dialog.peerId.isAnyChat() && chat?._ === 'channel' && !!chat.pFlags?.broadcast
    };
  }), peerId);
}

type ChatLike = {peerId: PeerId, isBroadcast: boolean, threadId?: number, bubbles: {chatInner: HTMLElement, scrollable: {container: HTMLElement, loadedAll: {bottom: boolean}}}};

let current: {chat: ChatLike, card: HTMLElement, next: PeerId, detach: () => void};

/** The card stands right after the last post, and only once the channel's end is loaded */
function place() {
  if(!current) return;
  const {chat, card} = current;
  const {chatInner, scrollable} = chat.bubbles;
  const show = !!current.next && scrollable.loadedAll.bottom && !!chatInner.parentElement;
  if(!show) {
    card.remove();
    return;
  }
  if(chatInner.nextElementSibling !== card) chatInner.after(card);
}

function makeCard(open: () => void) {
  const card = document.createElement('button');
  card.className = CARD_CLASS;
  card.addEventListener('click', open);
  return card;
}

export function initNextChannel() {
  import('@lib/appImManager').then(({default: appImManager}) => {
    const update = async() => {
      current?.detach();
      current = undefined;
      const chat = appImManager.chat as any as ChatLike;
      if(!chat?.peerId || !chat.isBroadcast || chat.threadId || !plumaSettings().nextChannel) return;
      const peerId = chat.peerId;
      const card = makeCard(() => {
        if(current?.next) appImManager.setPeer({peerId: current.next});
      });
      const container = chat.bubbles.scrollable.container;
      let frame = 0;
      const onScroll = () => {
        if(frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          place();
        });
      };
      container.addEventListener('scroll', onScroll, {passive: true});
      current = {chat, card, next: undefined, detach: () => {
        container.removeEventListener('scroll', onScroll);
        cancelAnimationFrame(frame);
        card.remove();
      }};

      const next = await findNextChannel(peerId).catch((): PeerId => undefined);
      if(current?.chat !== chat || appImManager.chat?.peerId !== peerId) return;
      current.next = next;
      if(next) {
        const title = (apiManagerProxy.getChat(next.toChatId()) as any)?.title || '';
        card.textContent = pt(`↓ Дальше: ${title}`, `↓ Next: ${title}`);
        card.dir = 'auto';
      }
      place();
    };
    appImManager.addEventListener('peer_changed', () => setTimeout(update, 0));
    update();
  });
}
