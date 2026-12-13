/*
 * PlumaGram — «Газета»: the posts of all one's channels as one feed, as in the Android app. Posts full width
 * without bubbles; the channel's avatar and name on top (a run of posts of one channel is one group), views and
 * time at the bottom right, reactions at the bottom left; long posts folded with «Показать полностью»; oldest
 * on top, opened at the first unread one. A post scrolled past is marked read in its channel — a switch
 * («Отмечать прочитанным»), on by default as in the app.
 */

import rootScope from '@lib/rootScope';
import {bindManagersToSession} from '@lib/accounts/bindManagersToAccount';
import {formatDate, plumaSettings, pt} from '@/plumagram/settings';
import {withoutSubscribeLine} from '@/plumagram/subscribeLine';
import {closeOverlay, createOverlay, focusSoon, makeCaption, makeLinkRow, makeSwitchRow, makeTitle, openChoicePicker} from '@/plumagram/overlay';
import {matchChannel, nextShelfColor, orderChannels, SHELF_COLORS, tickedFirst, type ChannelEntry, type GazetaOrder, type GazetaShelf} from '@/plumagram/gazetaShelves';
import {toast} from '@components/toast';
import {copyTextToClipboard} from '@helpers/clipboard';
import createContextMenu from '@helpers/dom/createContextMenu';
import type {ButtonMenuItemOptionsVerifiable} from '@components/buttonMenu';
import Icon from '@components/icon';
import wrapRichText from '@lib/richTextProcessor/wrapRichText';
import I18n from '@lib/langPack';
import numberThousandSplitter from '@helpers/number/numberThousandSplitter';
import type {Chat, Message, MessageEntity} from '@layer';
import {getMiddleware, Middleware} from '@helpers/middleware';

const PER_CHANNEL = 30, FOLD_LINES = 8;
const SETTINGS_KEY = 'plumagram:gazeta';

type GazetaSettings = {
  markRead: boolean,
  archived: boolean,
  hidden: string[],
  /** own collections of channels, and the one open ('' — «Все») */
  shelves: GazetaShelf[],
  activeShelf: string,
  /** the order of the channels' list in the settings */
  order: GazetaOrder
};

const DEFAULT_SETTINGS: GazetaSettings = {markRead: true, archived: false, hidden: [], shelves: [], activeShelf: '', order: 'chats'};

function loadSettings(): GazetaSettings {
  try {
    const settings: GazetaSettings = {...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')};
    if(!settings.shelves.some((shelf) => shelf.id === settings.activeShelf)) settings.activeShelf = '';
    return settings;
  } catch(err) {
    return {...DEFAULT_SETTINGS};
  }
}

function saveSettings(settings: GazetaSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch(err) {}
}

type Post = {message: Message.message, channel: Chat.channel, unread: boolean};
type FeedChannel = {channel: Chat.channel, readMax: number, unread: number};

/** Every channel one reads, in the chat list's order */
async function loadChannels(archived: boolean): Promise<FeedChannel[]> {
  const managers = bindManagersToSession(rootScope.managers);
  const folders = archived ? [0, 1] : [0];
  const channels: FeedChannel[] = [];
  for(const folder_id of folders) {
    const result = await managers.apiManager.invokeApi('messages.getDialogs', {
      offset_date: 0, offset_id: 0, offset_peer: {_: 'inputPeerEmpty'}, limit: 100, hash: '0', folder_id
    }) as any;
    // * the app learns these channels too: their avatars and names are drawn by it
    await managers.appPeersManager.saveApiPeers(result);
    const chats = new Map<string, Chat.channel>((result.chats || []).map((chat: any) => ['' + chat.id, chat]));
    for(const dialog of result.dialogs || []) {
      if(dialog.peer?._ !== 'peerChannel') continue;
      const channel = chats.get('' + dialog.peer.channel_id);
      if(!channel?.pFlags?.broadcast) continue;
      channels.push({channel, readMax: dialog.read_inbox_max_id || 0, unread: dialog.unread_count || 0});
    }
  }
  return channels;
}

/** The channels the feed shows now: not hidden, and in the open collection when there is one */
function feedChannels(channels: FeedChannel[], settings: GazetaSettings) {
  const shelf = settings.shelves.find((shelf) => shelf.id === settings.activeShelf);
  return channels.filter(({channel}) => {
    const id = '' + channel.id;
    return !settings.hidden.includes(id) && (!shelf || shelf.channels.includes(id));
  });
}

// * what was gathered stays a couple of minutes: a switch between collections or a return from the settings
// * draws the feed at once instead of asking every channel again
const CACHE_MS = 120e3;
let cache: {at: number, archived: boolean, channels: FeedChannel[], posts: Map<string, Post[]>};

async function loadPosts(settings: GazetaSettings): Promise<Post[]> {
  const managers = bindManagersToSession(rootScope.managers);
  if(!cache || cache.archived !== settings.archived || Date.now() - cache.at > CACHE_MS) {
    cache = {at: Date.now(), archived: settings.archived, channels: await loadChannels(settings.archived), posts: new Map()};
  }
  const {posts: cached} = cache;
  const posts: Post[] = [];
  const channels = feedChannels(cache.channels, settings).filter(({channel}) => {
    const have = cached.get('' + channel.id);
    if(have) posts.push(...have);
    return !have;
  });
  await Promise.all(channels.map(async({channel, readMax, unread}) => {
    const history = await managers.apiManager.invokeApi('messages.getHistory', {
      peer: {_: 'inputPeerChannel', channel_id: channel.id, access_hash: channel.access_hash},
      offset_id: 0, offset_date: 0, add_offset: 0, limit: Math.max(PER_CHANNEL, Math.min(unread, 100)), max_id: 0, min_id: 0, hash: '0'
    } as any).catch((): any => undefined) as any;
    const own: Post[] = [];
    for(const message of (history?.messages || []) as Message.message[]) {
      if(message._ !== 'message') continue;
      own.push({message, channel, unread: message.id > readMax});
    }
    if(history) cached.set('' + channel.id, own);
    posts.push(...own);
  }));

  // * an album is one post: its first message, with the count of the others
  posts.sort((a, b) => a.message.date - b.message.date || a.message.id - b.message.id);
  return posts;
}

function formatViews(views: number) {
  if(views >= 1e6) return (views / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if(views >= 1e3) return (views / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
  return '' + views;
}

/** The picture of a post, as wide as the feed — not the biggest one */
function pickPhoto(message: Message.message) {
  const media = message.media as any;
  const photo = media?._ === 'messageMediaPhoto' ? media.photo : undefined;
  const document = media?._ === 'messageMediaDocument' ? media.document : undefined;
  const target = photo || document;
  const sizes = (photo?.sizes || document?.thumbs || []).filter((s: any) => s._ === 'photoSize' || s._ === 'photoSizeProgressive');
  if(!target || !sizes.length) return;
  const size = sizes.find((s: any) => s.w >= 600) || sizes[sizes.length - 1];
  return {target, size: size as {w: number, h: number}};
}

// * the feed's own picture URLs, revoked when it closes
const photoUrls: string[] = [];

async function photoUrl({target, size}: ReturnType<typeof pickPhoto>): Promise<string> {
  const {default: appDownloadManager} = await import('@lib/appDownloadManager');
  const blob = await appDownloadManager.downloadMedia({media: target, thumb: size as any}) as Blob;
  const url = URL.createObjectURL(blob);
  photoUrls.push(url);
  return url;
}

function renderPost(post: Post, showHeader: boolean, avatars: Map<string, HTMLElement>, folds: HTMLElement[], lazyTexts: HTMLElement[], middleware: Middleware) {
  const {message, channel} = post;
  const card = document.createElement('article');
  card.className = 'pg-gz-post' + (showHeader ? ' is-first' : '') + (post.unread ? ' is-unread' : '');
  card.dataset.channel = '' + channel.id;
  card.dataset.id = '' + message.id;

  if(showHeader) {
    const header = document.createElement('div');
    header.className = 'pg-gz-header';
    const avatar = document.createElement('div');
    avatar.className = 'pg-gz-avatar';
    avatar.textContent = (channel.title || '?').slice(0, 1).toUpperCase();
    avatars.set(channel.id + ':' + message.id, avatar);
    const name = document.createElement('div');
    name.className = 'pg-gz-name';
    name.textContent = channel.title;
    name.dir = 'auto';
    header.append(avatar, name);
    card.append(header);
  }

  const photo = pickPhoto(message);
  if(photo) {
    const picture = document.createElement('div');
    picture.className = 'pg-gz-photo';
    const isVideo = (message.media as any).document?.attributes?.some((a: any) => a._ === 'documentAttributeVideo');
    if(isVideo) picture.append(Icon('play_filled', 'pg-gz-play'));
    // * its place is kept before it loads: the feed opened at the first unread post does not jump away from it
    if(photo.size.w && photo.size.h) picture.style.setProperty('--pg-ratio', '' + photo.size.h / photo.size.w);
    card.append(picture);
    photoUrl(photo).then((url) => {
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      img.decoding = 'async';
      img.addEventListener('load', () => img.classList.add('is-loaded'), {once: true});
      picture.append(img);
    }, () => picture.remove());
  }

  const shown = message.message ? (plumaSettings().hideSubscribeLine ? withoutSubscribeLine(message.message, message.entities, channel) : {text: message.message, entities: message.entities || []}) : undefined;
  if(shown?.text) {
    const text = document.createElement('div');
    text.className = 'pg-gz-text';
    // * with its formatting, links and custom emoji, as the app draws a message; custom emoji are drawn on a
    // * canvas the size of the text — only for the posts one scrolls to, plain text until then
    const draw = () => text.replaceChildren(wrapRichText(shown.text, {entities: shown.entities, middleware}));
    if(shown.entities.some((entity) => entity._ === 'messageEntityCustomEmoji')) {
      text.textContent = shown.text;
      (text as any).pgDraw = draw;
      lazyTexts.push(text);
    } else draw();
    text.dir = 'auto';
    card.append(text);
    folds.push(text);
  }

  const footer = document.createElement('div');
  footer.className = 'pg-gz-footer';
  const reactions = document.createElement('div');
  reactions.className = 'pg-gz-reactions';
  for(const result of ((message.reactions as any)?.results || []).slice(0, 6)) {
    const emoji = result.reaction?.emoticon || (result.reaction?._ === 'reactionPaid' ? '⭐' : '◆');
    const chip = document.createElement('span');
    chip.className = 'pg-gz-reaction';
    chip.textContent = `${emoji} ${formatViews(result.count)}`;
    reactions.append(chip);
  }
  const meta = document.createElement('div');
  meta.className = 'pg-gz-meta';
  const time = new Date(message.date * 1000);
  const sameDay = time.toDateString() === new Date().toDateString();
  if(message.views) {
    const views = document.createElement('span');
    views.className = 'pg-gz-views';
    views.append(Icon('eye'), formatViews(message.views));
    meta.append(views);
  }
  // * a date of its own direction: «2 мар. 09:14» is not reordered by a right-to-left line
  const date = document.createElement('span');
  date.dir = 'auto';
  date.textContent = (sameDay ? '' : formatDate(time, {day: 'numeric', month: 'short'}) + ' ') +
    formatDate(time, {hour: '2-digit', minute: '2-digit'});
  meta.append(date);
  footer.append(reactions, meta);
  card.append(footer);
  return card;
}

function postLink(post: Post) {
  const username = (post.channel as any).username || (post.channel as any).usernames?.find((u: any) => u.pFlags?.active)?.username;
  return username ? `https://t.me/${username}/${post.message.id}` : `https://t.me/c/${post.channel.id}/${post.message.id}`;
}

/** The menu of a post — the app's own context menu: show in the channel, copy, link, forward, hide the channel */
function attachPostMenu(list: HTMLElement, overlay: HTMLElement, middleware: Middleware) {
  const managers = bindManagersToSession(rootScope.managers);
  let post: Post;
  createContextMenu({
    listenTo: list,
    listenForClick: true,
    middleware,
    // * in our window, over it: the app's overlay root lies under our windows
    appendTo: overlay,
    // * a click on a link, «Показать полностью» or with text selected is not a call for the menu
    findElement: (e) => {
      const target = e.target as HTMLElement;
      if(target.closest('a, button') || (e.type === 'click' && getSelection()?.toString())) return;
      const card = target.closest<HTMLElement>('.pg-gz-post');
      post = card && (card as any).pgPost;
      return post && card;
    },
    buttons: [{
      icon: 'message_jump',
      regularText: pt('Показать в канале', 'Show in the channel'),
      onClick: async() => {
        const {channel, message} = post;
        closeOverlay();
        const {default: appImManager} = await import('@lib/appImManager');
        appImManager.setPeer({peerId: channel.id.toPeerId(true), lastMsgId: message.id});
      }
    }, {
      icon: 'copy',
      regularText: pt('Копировать текст', 'Copy the text'),
      verify: () => !!post.message.message,
      onClick: () => {
        copyTextToClipboard(post.message.message);
        toast(pt('Текст скопирован', 'Text copied'));
      }
    }, {
      icon: 'link',
      regularText: pt('Скопировать ссылку', 'Copy the link'),
      onClick: () => {
        copyTextToClipboard(postLink(post));
        toast(pt('Ссылка скопирована', 'Link copied'));
      }
    }, {
      icon: 'forward',
      regularText: pt('Переслать…', 'Forward…'),
      onClick: async() => {
        const peerId = post.channel.id.toPeerId(true), mid = post.message.id;
        const {hotReloadGuard} = await import('@lib/solidjs/hotReloadGuardProvider');
        await managers.appMessagesManager.reloadMessages(peerId, [mid]);
        hotReloadGuard.showForwardPopup({[peerId]: [mid]});
      }
    }, ...shelfButtons(() => post, list), {
      icon: 'hide',
      danger: true,
      separator: true,
      regularText: pt('Скрыть канал из Газеты', 'Hide the channel from Gazeta'),
      onClick: () => {
        const {channel} = post;
        const settings = loadSettings();
        if(!settings.hidden.includes('' + channel.id)) settings.hidden.push('' + channel.id);
        saveSettings(settings);
        toast(pt(`«${channel.title}» больше не в Газете`, `«${channel.title}» is out of Gazeta`));
        // * its posts leave the feed at once, the rest stays where it was
        list.querySelectorAll(`.pg-gz-post[data-channel="${channel.id}"]`).forEach((el) => el.remove());
      }
    }]
  });
}

/** Long posts folded to FOLD_LINES with «Показать полностью»: every height read first, then every fold written */
function foldLongPosts(texts: HTMLElement[]) {
  if(!texts.length) return;
  const lineHeight = parseFloat(getComputedStyle(texts[0]).lineHeight) || 20;
  const long = texts.filter((text) => text.scrollHeight > lineHeight * (FOLD_LINES + 1));
  long.forEach((text) => {
    text.classList.add('is-folded');
    text.style.maxHeight = lineHeight * FOLD_LINES + 'px';
    const more = document.createElement('button');
    more.className = 'pg-gz-more';
    more.textContent = pt('Показать полностью', 'Show in full');
    more.addEventListener('click', () => {
      text.classList.remove('is-folded');
      text.style.maxHeight = '';
      more.remove();
    });
    text.after(more);
  });
}

/** Real avatars of the channels, drawn after the feed is shown */
async function fillAvatars(avatars: Map<string, HTMLElement>, posts: Post[], middleware: Middleware) {
  const {avatarNew} = await import('@components/avatarNew');
  for(const [key, holder] of avatars) {
    const channelId = key.split(':')[0];
    const post = posts.find((p) => '' + p.channel.id === channelId);
    if(!post) continue;
    try {
      const avatar = avatarNew({middleware, size: 36, peerId: post.channel.id.toPeerId(true)});
      avatar.render?.();
      holder.textContent = '';
      holder.append(avatar.element as HTMLElement);
    } catch(err) {}
  }
}

/** The texts with custom emoji are drawn in full as they come near the view, once */
function drawWhenNear(list: HTMLElement, texts: HTMLElement[]) {
  const observer = new IntersectionObserver((entries) => {
    for(const entry of entries) {
      if(!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      (entry.target as any).pgDraw();
    }
  }, {root: list, rootMargin: '600px 0px'});
  texts.forEach((text) => observer.observe(text));
  return observer;
}

let markReadTimer: number;

/** Posts scrolled past are marked read in their channels (in batches, a moment later) */
function watchRead(list: HTMLElement, settings: GazetaSettings) {
  const managers = bindManagersToSession(rootScope.managers);
  const pending = new Map<string, {channel: Chat.channel, maxId: number}>();
  const observer = new IntersectionObserver((entries) => {
    if(!settings.markRead) return;
    for(const entry of entries) {
      const card = entry.target as HTMLElement;
      if(!entry.isIntersecting || !card.classList.contains('is-unread')) continue;
      card.classList.remove('is-unread');
      // * the kept feed knows it too: back in it, the post is read
      ((card as any).pgPost as Post).unread = false;
      const channel = (card as any).pgChannel as Chat.channel;
      const id = +card.dataset.id;
      const was = pending.get(card.dataset.channel);
      if(!was || was.maxId < id) pending.set(card.dataset.channel, {channel, maxId: id});
    }
    clearTimeout(markReadTimer);
    markReadTimer = window.setTimeout(() => {
      pending.forEach(({channel, maxId}) => {
        managers.apiManager.invokeApi('channels.readHistory', {
          channel: {_: 'inputChannel', channel_id: channel.id, access_hash: channel.access_hash},
          max_id: maxId
        } as any).catch(() => {});
      });
      pending.clear();
    }, 1500);
  }, {root: list, threshold: 0.6});
  list.querySelectorAll('.pg-gz-post').forEach((card) => observer.observe(card));
  return observer;
}

export async function openGazeta() {
  const settings = loadSettings();
  const panel = document.createElement('div');
  panel.className = 'pg-panel pg-gz-panel';
  panel.setAttribute('role', 'dialog');
  panel.tabIndex = -1;

  const title = makeTitle(pt('Газета', 'Gazeta'));
  const settingsButton = document.createElement('button');
  settingsButton.className = 'pg-close';
  settingsButton.append(Icon('settings'));
  settingsButton.setAttribute('aria-label', pt('Настройки Газеты', 'Gazeta settings'));
  settingsButton.addEventListener('click', () => openGazetaSettings());
  title.insertBefore(settingsButton, title.lastElementChild);

  const list = document.createElement('div');
  list.className = 'pg-gz-list';
  list.textContent = pt('Собираю посты каналов…', 'Gathering the channels\' posts…');
  panel.append(title);
  if(settings.shelves.length) panel.append(makeShelfBar(settings));
  panel.append(list);
  const overlay = createOverlay(panel);
  focusSoon(panel);

  let posts: Post[];
  try {
    posts = await loadPosts(settings);
  } catch(err) {
    list.textContent = pt('Не удалось загрузить каналы', 'Could not load the channels');
    return;
  }
  if(!list.isConnected) return;
  if(!posts.length) {
    list.textContent = settings.activeShelf ?
      pt('В этой подборке пока нет постов. Каналы в неё добавляются в настройках «Газеты» или из меню поста.', 'No posts in this collection yet. Channels are added to it in Gazeta settings or from a post\'s menu.') :
      pt('В подписках нет каналов.', 'No channels in your subscriptions.');
    return;
  }

  const avatars = new Map<string, HTMLElement>();
  const middlewareHelper = getMiddleware();
  list.textContent = '';
  let firstUnread: HTMLElement;
  const folds: HTMLElement[] = [], lazyTexts: HTMLElement[] = [];
  posts.forEach((post, idx) => {
    const previous = posts[idx - 1];
    const card = renderPost(post, !previous || previous.channel.id !== post.channel.id, avatars, folds, lazyTexts, middlewareHelper.get());
    (card as any).pgChannel = post.channel;
    (card as any).pgPost = post;
    if(post.unread && !firstUnread) {
      firstUnread = card;
      const divider = document.createElement('div');
      divider.className = 'pg-gz-divider';
      divider.textContent = pt('Непрочитанные', 'Unread');
      list.append(divider);
    }
    list.append(card);
  });

  // * opened at the first unread post, or at the newest one when all are read
  requestAnimationFrame(() => {
    foldLongPosts(folds);
    if(firstUnread) firstUnread.previousElementSibling?.scrollIntoView({block: 'start'});
    else list.scrollTop = list.scrollHeight;
  });

  fillAvatars(avatars, posts, middlewareHelper.get());
  attachPostMenu(list, overlay, middlewareHelper.get());
  const observer = watchRead(list, settings);
  const drawObserver = drawWhenNear(list, lazyTexts);
  new MutationObserver((_, self) => {
    if(!panel.isConnected) {
      self.disconnect();
      observer.disconnect();
      drawObserver.disconnect();
      middlewareHelper.destroy();
      photoUrls.splice(0).forEach((url) => URL.revokeObjectURL(url));
    }
  }).observe(document.body, {childList: true});
}

/** «Все» and the collections under the header: a click opens one, the feed showing only its channels */
function makeShelfBar(settings: GazetaSettings) {
  const bar = document.createElement('div');
  bar.className = 'pg-gz-shelves';
  bar.setAttribute('role', 'tablist');
  const tabs = [{id: '', name: pt('Все', 'All'), color: ''}, ...settings.shelves];
  tabs.forEach(({id, name, color}) => {
    const tab = document.createElement('button');
    tab.className = 'pg-gz-shelf' + (id === settings.activeShelf ? ' is-active' : '');
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(id === settings.activeShelf));
    tab.textContent = name;
    tab.dir = 'auto';
    if(color) tab.style.setProperty('--pg-shelf-color', color);
    tab.addEventListener('click', () => {
      if(id === settings.activeShelf) return;
      const fresh = loadSettings();
      fresh.activeShelf = id;
      saveSettings(fresh);
      closeOverlay();
      openGazeta();
    });
    bar.append(tab);
  });
  return bar;
}

/**
 * «Сортировать»: the collections right in a post's menu — «В подборку «…»» puts its channel in, «Убрать из «…»»
 * takes it out (the feed stays open under the menu); with no collection yet, a hint where to make one
 */
function shelfButtons(getPost: () => Post, list: HTMLElement): ButtonMenuItemOptionsVerifiable[] {
  const {shelves} = loadSettings();
  if(!shelves.length) return [{
    icon: 'folder',
    regularText: pt('Сортировать…', 'Sort…'),
    onClick: () => toast(pt('Подборок пока нет — первую можно создать в настройках «Газеты»', 'No collections yet — make the first one in Gazeta settings'))
  }];

  const inShelf = (shelfId: string) => !!loadSettings().shelves.find((s) => s.id === shelfId)?.channels.includes('' + getPost().channel.id);
  const toggle = (shelf: GazetaShelf) => {
    const {channel} = getPost();
    const id = '' + channel.id;
    const fresh = loadSettings();
    const target = fresh.shelves.find((s) => s.id === shelf.id);
    if(!target) return;
    const had = target.channels.includes(id);
    target.channels = had ? target.channels.filter((c) => c !== id) : [...target.channels, id];
    saveSettings(fresh);
    toast(had ?
      pt(`«${channel.title}» убран из подборки «${shelf.name}»`, `«${channel.title}» is out of «${shelf.name}»`) :
      pt(`«${channel.title}» — в подборке «${shelf.name}»`, `«${channel.title}» is in «${shelf.name}»`));
    // * taken out of the open collection, its posts leave the feed at once
    if(had && fresh.activeShelf === shelf.id) list.querySelectorAll(`.pg-gz-post[data-channel="${id}"]`).forEach((el) => el.remove());
  };

  return shelves.flatMap((shelf): ButtonMenuItemOptionsVerifiable[] => [{
    icon: 'folder',
    regularText: pt(`В подборку «${shelf.name}»`, `To «${shelf.name}»`),
    verify: () => !inShelf(shelf.id),
    onClick: () => toggle(shelf)
  }, {
    icon: 'folder',
    regularText: pt(`Убрать из «${shelf.name}»`, `Out of «${shelf.name}»`),
    verify: () => inShelf(shelf.id),
    onClick: () => toggle(shelf)
  }]);
}

function openGazetaSettings() {
  const settings = loadSettings();
  const panel = document.createElement('div');
  panel.className = 'pg-panel';
  panel.setAttribute('role', 'dialog');
  panel.tabIndex = -1;

  const row = (key: 'markRead' | 'archived', text: string, sub: string) => makeSwitchRow(text, sub, () => settings[key], () => {
    settings[key] = !settings[key];
    saveSettings(settings);
  }, {icon: key === 'markRead' ? 'readchats' : 'archive'});

  const reopen = () => openGazetaSettings();
  const orderNames: {[key in GazetaOrder]: string} = {
    chats: pt('Как в списке чатов', 'As in the chat list'),
    name: pt('По алфавиту', 'Alphabetical'),
    subscribers: pt('По подписчикам', 'By subscribers')
  };

  const scroll = document.createElement('div');
  scroll.className = 'pg-list';
  scroll.append(
    row('markRead', pt('Отмечать прочитанным', 'Mark as read'), pt('Пролистанный пост — прочитан и в канале', 'A post scrolled past is read in its channel too')),
    row('archived', pt('Каналы из архива', 'Archived channels'), pt('Показывать и посты каналов из архива', 'Show the posts of archived channels too')),
    makeCaption(pt('Каналы', 'Channels')),
    makeLinkRow('channel', pt('Каналы в «Газете»', 'Channels in Gazeta'), () => {
      closeOverlay();
      openChannelPicker(pt('Каналы в «Газете»', 'Channels in Gazeta'), (id) => !loadSettings().hidden.includes(id), (id) => {
        const fresh = loadSettings();
        fresh.hidden = fresh.hidden.includes(id) ? fresh.hidden.filter((h) => h !== id) : [...fresh.hidden, id];
        saveSettings(fresh);
      }, reopen);
    }),
    makeLinkRow('down_up', pt('Порядок', 'Order') + ': ' + orderNames[settings.order], () => {
      openChoicePicker(pt('Порядок', 'Order'), (Object.keys(orderNames) as GazetaOrder[]).map((order) => ({
        text: (order === settings.order ? '✓ ' : '') + orderNames[order],
        run: () => {
          const fresh = loadSettings();
          fresh.order = order;
          saveSettings(fresh);
          reopen();
        }
      })));
    }),
    makeCaption(pt('Подборки', 'Collections')),
    ...settings.shelves.map((shelf) => {
      const link = makeLinkRow('folder', shelf.name, () => {
        closeOverlay();
        openShelfEditor(shelf.id);
      });
      link.style.setProperty('--pg-shelf-color', shelf.color);
      link.classList.add('pg-gz-shelf-row');
      return link;
    }),
    makeLinkRow('add', pt('Новая подборка', 'New collection'), () => {
      closeOverlay();
      openShelfEditor();
    })
  );
  const hint = document.createElement('div');
  hint.className = 'pg-settings-hint';
  hint.textContent = pt('Когда подборка открыта в «Газете», показываются только эти каналы.', 'When a collection is open in Gazeta, only its channels are shown.');
  scroll.append(hint);

  panel.append(makeTitle(pt('Настройки Газеты', 'Gazeta settings'), true, () => openGazeta()), scroll);
  createOverlay(panel, undefined, () => openGazeta());
  focusSoon(panel);
}

/** The channels one reads, as entries for a list: the kept ones when the feed has just gathered them */
async function channelEntries(): Promise<(ChannelEntry & {channel: Chat.channel})[]> {
  const settings = loadSettings();
  const channels = cache?.archived === settings.archived && Date.now() - cache.at < CACHE_MS ? cache.channels : await loadChannels(settings.archived);
  return orderChannels(channels.map(({channel}) => ({
    id: '' + channel.id,
    title: channel.title,
    username: channel.username || channel.usernames?.find((u) => u.pFlags?.active)?.username,
    subscribers: channel.participants_count,
    channel
  })), settings.order);
}

/** A list of the channels with ticks and «Найти канал» over it: the ticked first, in the chosen order */
async function openChannelPicker(titleText: string, isTicked: (id: string) => boolean, toggle: (id: string) => void, onBack: () => void, footer?: HTMLElement) {
  const panel = document.createElement('div');
  panel.className = 'pg-panel pg-gz-picker';
  panel.setAttribute('role', 'dialog');
  panel.tabIndex = -1;

  const searchBar = document.createElement('label');
  searchBar.className = 'pg-palette-search';
  const input = document.createElement('input');
  input.className = 'pg-palette-input';
  input.placeholder = pt('Найти канал', 'Find a channel');
  input.setAttribute('aria-label', pt('Поиск каналов', 'Search channels'));
  searchBar.append(Icon('search'), input);

  const count = document.createElement('div');
  count.className = 'pg-settings-caption';
  const list = document.createElement('div');
  list.className = 'pg-list';
  list.textContent = pt('Собираю каналы…', 'Gathering the channels…');

  panel.append(makeTitle(titleText, true, onBack), searchBar, count, list);
  if(footer) panel.append(footer);
  createOverlay(panel, undefined, onBack);
  focusSoon(input);

  let entries: Awaited<ReturnType<typeof channelEntries>>;
  try {
    entries = await channelEntries();
  } catch(err) {
    list.textContent = pt('Не удалось загрузить каналы', 'Could not load the channels');
    return;
  }
  // * the ticked go first once, when the list opens: a tick given here does not make the row jump away
  entries = tickedFirst(entries, (entry) => isTicked(entry.id));

  const render = () => {
    const found = entries.filter((entry) => matchChannel(entry, input.value));
    const ticked = entries.filter((entry) => isTicked(entry.id)).length;
    count.textContent = input.value.trim() ?
      (found.length ? pt(`Найдено: ${found.length}`, `Found: ${found.length}`) : pt('Каналы не найдены', 'No channels found')) :
      pt(`Каналы: ${ticked} из ${entries.length}`, `Channels: ${ticked} of ${entries.length}`);
    list.replaceChildren(...found.map((entry) => {
      const sub = [entry.username ? '@' + entry.username : '', entry.subscribers ? I18n.format('Subscribers', true, [numberThousandSplitter(entry.subscribers)]) : ''].filter(Boolean).join(' · ');
      return makeSwitchRow(entry.title, sub, () => isTicked(entry.id), () => {
        toggle(entry.id);
        const ticked = entries.filter((e) => isTicked(e.id)).length;
        if(!input.value.trim()) count.textContent = pt(`Каналы: ${ticked} из ${entries.length}`, `Channels: ${ticked} of ${entries.length}`);
      });
    }));
  };
  input.addEventListener('input', render);
  render();
}

/** A collection made or changed: its name, its channels, and «Удалить» for one that is there */
function openShelfEditor(shelfId?: string) {
  const settings = loadSettings();
  const existing = settings.shelves.find((shelf) => shelf.id === shelfId);
  // * a new one is kept only once it has a name: until then its channels are held here
  const draft: GazetaShelf = existing ? {...existing, channels: existing.channels.slice()} :
    {id: '' + Date.now(), name: '', color: nextShelfColor(settings.shelves), channels: []};

  const save = () => {
    const fresh = loadSettings();
    const at = fresh.shelves.findIndex((shelf) => shelf.id === draft.id);
    if(at === -1) fresh.shelves.push(draft);
    else fresh.shelves[at] = draft;
    saveSettings(fresh);
  };

  const footer = document.createElement('div');
  footer.className = 'pg-gz-shelf-footer';
  const name = document.createElement('input');
  name.className = 'pg-palette-input';
  name.value = draft.name;
  name.maxLength = 32;
  name.dir = 'auto';
  name.placeholder = pt('Название подборки', 'Collection name');
  name.setAttribute('aria-label', pt('Название', 'Name'));
  name.addEventListener('input', () => {
    draft.name = name.value.trim();
    if(existing && draft.name) save();
  });

  const colors = document.createElement('div');
  colors.className = 'pg-gz-shelf-colors';
  colors.setAttribute('role', 'radiogroup');
  SHELF_COLORS.forEach((color) => {
    const dot = document.createElement('button');
    dot.className = 'pg-gz-shelf-color' + (color === draft.color ? ' is-active' : '');
    dot.style.setProperty('--pg-shelf-color', color);
    dot.setAttribute('role', 'radio');
    dot.setAttribute('aria-checked', String(color === draft.color));
    dot.setAttribute('aria-label', color);
    dot.addEventListener('click', () => {
      draft.color = color;
      colors.querySelectorAll('.pg-gz-shelf-color').forEach((d) => {
        d.classList.toggle('is-active', d === dot);
        d.setAttribute('aria-checked', String(d === dot));
      });
      if(existing) save();
    });
    colors.append(dot);
  });

  const done = document.createElement('button');
  done.className = 'btn-primary btn-color-primary pg-gz-shelf-done';
  done.textContent = existing ? pt('Готово', 'Done') : pt('Создать', 'Create');
  done.addEventListener('click', () => {
    if(!draft.name) {
      toast(pt('Дайте подборке название', 'Give the collection a name'));
      name.focus();
      return;
    }
    save();
    closeOverlay();
    openGazetaSettings();
  });

  footer.append(name, colors, done);
  if(existing) {
    const remove = document.createElement('button');
    remove.className = 'btn-primary btn-transparent danger pg-gz-shelf-delete';
    remove.textContent = pt('Удалить подборку', 'Delete the collection');
    remove.addEventListener('click', () => {
      const fresh = loadSettings();
      fresh.shelves = fresh.shelves.filter((shelf) => shelf.id !== draft.id);
      if(fresh.activeShelf === draft.id) fresh.activeShelf = '';
      saveSettings(fresh);
      toast(pt(`Подборка «${draft.name}» удалена`, `Collection «${draft.name}» deleted`));
      closeOverlay();
      openGazetaSettings();
    });
    footer.append(remove);
  }

  openChannelPicker(existing ? existing.name : pt('Новая подборка', 'New collection'), (id) => draft.channels.includes(id), (id) => {
    draft.channels = draft.channels.includes(id) ? draft.channels.filter((c) => c !== id) : [...draft.channels, id];
    if(existing) save();
  }, () => openGazetaSettings(), footer);
}
