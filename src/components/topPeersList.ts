import rootScope from '@lib/rootScope';
import {bindManagersToSession} from '@lib/accounts/bindManagersToAccount';
import {createSearchGroup, SearchGroup} from '@components/searchGroup';
import {Middleware} from '@helpers/middleware';
import type {MyTopPeer, TopPeerType} from '@lib/appManagers/appUsersManager';
import {hotReloadGuard} from '@lib/solidjs/hotReloadGuardProvider';

/**
 * Renders one peer the way the left sidebar's search renders its top-peers row: a bigger avatar
 * over a first-name-only title, no subtitle, no status icons. Shared so surfaces that show the
 * same "people" tiles from a different source — the empty-column Chats tip card — look identical
 * to the search instead of re-implementing the item.
 */
export function renderTopPeerItem({peerId, container, middleware, autonomous = true, noIcons = true}: {
  peerId: PeerId,
  container: HTMLElement,
  middleware: Middleware,
  autonomous?: boolean,
  noIcons?: boolean
}) {
  const dialog = hotReloadGuard.appDialogsManager.addDialogNew({
    peerId,
    container,
    onlyFirstName: true,
    avatarSize: 'bigger',
    autonomous,
    noIcons,
    wrapOptions: {
      middleware
    },
    withStories: true
  });

  dialog.dom.subtitleEl.remove();

  return dialog;
}

export default function createTopPeersList({
  middleware,
  onFound,
  group,
  modifyPeers,
  className,
  forwardsFirst
}: {
  middleware: Middleware,
  onFound?: () => void,
  group?: SearchGroup,
  modifyPeers?: (peers: MyTopPeer[]) => MyTopPeer[],
  className?: string,
  /** PlumaGram, as in the app's share sheet: the people and chats one forwards to most come before the correspondents */
  forwardsFirst?: boolean
}) {
  const autonomous = !group;
  group ??= createSearchGroup({
    type: 'contacts',
    className: 'search-group-people' + (className ? ' ' + className : ''),
    autonomous,
    onFound,
    noIcons: true,
    middleware,
    scrollableX: true,
    clickable: !!onFound
  });

  const managers = bindManagersToSession(rootScope.managers);
  const types: TopPeerType[] = forwardsFirst ? ['forward_users', 'forward_chats', 'correspondents'] : ['correspondents'];
  const promise = Promise.all(types.map((type) => managers.appUsersManager.getTopPeers(type).catch((): MyTopPeer[] => []))).then((lists) => {
    if(!middleware()) return;
    const seen = new Set<PeerId>();
    let peers = lists.flat().filter((peer) => !seen.has(peer.id) && !!seen.add(peer.id));

    if(modifyPeers) {
      peers = modifyPeers(peers.slice());
    }

    peers.forEach((peer) => {
      renderTopPeerItem({
        peerId: peer.id,
        container: group.list,
        middleware,
        autonomous,
        noIcons: group.noIcons
      });
    });

    group.toggle();
  });

  return {group, promise};
}
