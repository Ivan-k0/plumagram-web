/* PlumaGram — which channel is «next» at the end of a channel: the choice alone, without the app */

/** The first channel after `peerId` in the list (then from the top) that has unread posts */
export function pickNextChannel(dialogs: {peerId: PeerId, unread: number, broadcast: boolean}[], peerId: PeerId) {
  const at = dialogs.findIndex((dialog) => dialog.peerId === peerId);
  const ordered = at === -1 ? dialogs : [...dialogs.slice(at + 1), ...dialogs.slice(0, at)];
  return ordered.find((dialog) => dialog.broadcast && dialog.unread > 0 && dialog.peerId !== peerId)?.peerId;
}
