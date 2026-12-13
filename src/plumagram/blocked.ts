/*
 * PlumaGram — «Скрывать сообщения заблокированных», as in the Android app: messages of the people and channels one
 * blocked are not shown in groups at all, not even as a strip. Only the display in this browser changes.
 */

import rootScope from '@lib/rootScope';
import {bindManagersToSession} from '@lib/accounts/bindManagersToAccount';
import {hotListen} from '@helpers/hotModule';
import {plumaSettings} from '@/plumagram/settings';

const blocked = new Set<PeerId>();
let loaded: Promise<void>;

/** The blocked list from the server, once per page; the changes come by `peer_block` */
function load() {
  return loaded ??= (async() => {
    const managers = bindManagersToSession(rootScope.managers);
    for(let offset = 0; ; offset += 100) {
      const {count, peerIds} = await managers.appUsersManager.getBlocked(offset, 100);
      peerIds.forEach((peerId) => blocked.add(peerId));
      if(!peerIds.length || offset + peerIds.length >= count) break;
    }
    refreshBubbles();
  })().catch(() => {
    loaded = undefined;
  });
}

function refreshBubbles() {
  document.querySelectorAll<HTMLElement>('.bubble[data-pg-from]').forEach((bubble) => {
    bubble.classList.toggle('pg-blocked-sender', isHidden(bubble.dataset.pgFrom.toPeerId()));
  });
}

function isHidden(peerId: PeerId) {
  return plumaSettings().hideBlocked && blocked.has(peerId);
}

/** Called for every bubble made: its sender is kept on it, and it is hidden when the sender is blocked */
export function markBubbleSender(bubble: HTMLElement, fromId: PeerId) {
  if(!fromId || fromId === rootScope.myId) return;
  bubble.dataset.pgFrom = '' + fromId;
  if(!plumaSettings().hideBlocked) return;
  load();
  if(blocked.has(fromId)) bubble.classList.add('pg-blocked-sender');
}

/** The switch turned: the bubbles on screen follow it */
export function onHideBlockedChanged() {
  if(plumaSettings().hideBlocked) load();
  refreshBubbles();
}

hotListen(import.meta.hot, rootScope, 'peer_block', ({peerId, blocked: isBlocked}) => {
  if(isBlocked === undefined) return;
  if(isBlocked) blocked.add(peerId);
  else blocked.delete(peerId);
  refreshBubbles();
});
