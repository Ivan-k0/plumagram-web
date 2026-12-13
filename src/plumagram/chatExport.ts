/*
 * PlumaGram — «Экспорт чата», as in the Android app: the ⋮ menu of a chat → the whole history saved as one file, a
 * page to read (HTML) or plain text (TXT). Only text: photos, videos and voice messages are marked by their kind.
 * Not offered where the chat forbids copying.
 */

import rootScope from '@lib/rootScope';
import {bindManagersToSession} from '@lib/accounts/bindManagersToAccount';
import {formatDate, pt} from '@/plumagram/settings';
import {closeOverlay, createOverlay, focusSoon, makeTitle, openChoicePicker} from '@/plumagram/overlay';
import {buildExport, exportFileName, type ExportedMessage, type ExportFormat} from '@/plumagram/chatExportFormat';
import {toast} from '@components/toast';
import getPeerId from '@appManagers/utils/peers/getPeerId';
import type {Message, MessageFwdHeader} from '@layer';

const PAGE = 100;

export function openChatExport(peerId: PeerId) {
  openChoicePicker(pt('Экспорт чата', 'Export chat'), [
    {text: pt('Веб-страница (HTML) — для чтения', 'Web page (HTML) — to read'), icon: 'link', run: () => runExport(peerId, 'html')},
    {text: pt('Обычный текст (TXT)', 'Plain text (TXT)'), icon: 'document', run: () => runExport(peerId, 'txt')}
  ]);
}

async function runExport(peerId: PeerId, format: ExportFormat) {
  const managers = bindManagersToSession(rootScope.managers);
  const [{default: getPeerTitle}, {default: wrapMessageForReply}] = await Promise.all([
    import('@components/wrappers/getPeerTitle'),
    import('@components/wrappers/messageForReply')
  ]);

  // * a window with the count as it grows; closing it stops the export
  const panel = document.createElement('div');
  panel.className = 'pg-panel';
  panel.setAttribute('role', 'dialog');
  panel.tabIndex = -1;
  const status = document.createElement('div');
  status.className = 'pg-settings-hint';
  status.setAttribute('role', 'status');
  status.textContent = pt('Загружено сообщений: 0', 'Messages loaded: 0');
  panel.append(makeTitle(pt('Экспорт чата', 'Export chat')), status);
  const overlay = createOverlay(panel);
  focusSoon(panel);
  const cancelled = () => !overlay.isConnected || overlay.classList.contains('is-closing');

  const names = new Map<PeerId, string>();
  const nameOf = async(id: PeerId) => {
    if(!id) return '';
    if(!names.has(id)) names.set(id, await getPeerTitle({peerId: id, plainText: true}).catch(() => ''));
    return names.get(id);
  };

  const exported: ExportedMessage[] = [];
  try {
    const title = await nameOf(peerId);
    for(let offsetId = 0; ;) {
      const result = await managers.appMessagesManager.requestHistory({peerId, offsetId, limit: PAGE});
      if(cancelled()) return;
      const messages = (result.messages || []) as Message[];
      for(const message of messages) {
        if(message._ !== 'message') continue;
        const text = message.media ?
          await wrapMessageForReply({message, plain: true}) as string :
          message.message;
        const fwd = message.fwd_from as MessageFwdHeader;
        exported.push({
          date: message.date,
          from: await nameOf(message.fromId || peerId),
          text: text || '',
          forwardedFrom: fwd ? (fwd.from_name || await nameOf(fwd.from_id && getPeerId(fwd.from_id))) || '?' : undefined,
          out: !!message.pFlags?.out
        });
      }
      status.textContent = pt(`Загружено сообщений: ${exported.length}`, `Messages loaded: ${exported.length}`);
      const last = messages[messages.length - 1];
      if(messages.length < PAGE || !last) break;
      offsetId = last.id;
    }

    exported.reverse();
    const stamp = formatDate(new Date(), {dateStyle: 'medium', timeStyle: 'short'});
    const content = buildExport(format, title, exported, {
      header: pt(`Сообщений: ${exported.length} · экспорт ${stamp}`, `Messages: ${exported.length} · exported ${stamp}`),
      forwarded: (name) => pt(`Переслано от ${name}`, `Forwarded from ${name}`)
    });
    const blob = new Blob([content], {type: format === 'html' ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFileName(title, format);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10e3);
    closeOverlay();
    toast(pt(`Экспортировано сообщений: ${exported.length}`, `Messages exported: ${exported.length}`));
  } catch(err) {
    if(cancelled()) return;
    closeOverlay();
    toast(pt(`Не удалось экспортировать: ${(err as ApiError)?.type || err}`, `Could not export: ${(err as ApiError)?.type || err}`));
  }
}
