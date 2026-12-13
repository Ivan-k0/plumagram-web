/*
 * PlumaGram — «Экспорт чата»'s file, without the app: the messages, oldest first, as a page to read (light and dark,
 * as the reader's system is) or as plain text.
 */

export type ExportedMessage = {
  date: number,
  from: string,
  text: string,
  forwardedFrom?: string,
  out?: boolean
};

export type ExportFormat = 'html' | 'txt';

const pad = (n: number) => String(n).padStart(2, '0');

export function formatStamp(date: number) {
  const d = new Date(date * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;'})[c]);
}

/** «Сообщений: N · экспорт дата» and the like, given in the reader's language by the caller */
export type ExportTexts = {header: string, forwarded: (name: string) => string};

export function buildExport(format: ExportFormat, title: string, messages: ExportedMessage[], texts: ExportTexts) {
  if(format === 'txt') {
    const lines = messages.map((m) => {
      const fwd = m.forwardedFrom ? `[${texts.forwarded(m.forwardedFrom)}] ` : '';
      return `[${formatStamp(m.date)}] ${m.from}: ${fwd}${m.text}`;
    });
    return `${title}\n${texts.header}\n\n${lines.join('\n')}\n`;
  }

  const rows = messages.map((m) => {
    const fwd = m.forwardedFrom ? `<div class="fwd">${escapeHtml(texts.forwarded(m.forwardedFrom))}</div>` : '';
    return `<div class="m${m.out ? ' out' : ''}"><div class="h"><b dir="auto">${escapeHtml(m.from)}</b> <time>${formatStamp(m.date)}</time></div>${fwd}<div class="t" dir="auto">${escapeHtml(m.text)}</div></div>`;
  });
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark;--bg:#f4f4f5;--card:#fff;--out:#e3f6d6;--text:#111;--muted:#707579;--accent:#3390ec}
@media(prefers-color-scheme:dark){:root{--bg:#0f0f10;--card:#1f1f22;--out:#2b3a24;--text:#eee;--muted:#9a9ea3;--accent:#8774e1}}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 system-ui,-apple-system,sans-serif}
main{max-width:720px;margin:0 auto;padding:16px}
h1{font-size:20px;margin:8px 0 2px}.sub{color:var(--muted);margin-bottom:16px}
.m{background:var(--card);border-radius:12px;padding:8px 12px;margin:6px 0}.m.out{background:var(--out)}
.h{font-size:13px}.h b{color:var(--accent)}time{color:var(--muted);margin-inline-start:6px}
.fwd{font-size:13px;color:var(--muted)}.t{white-space:pre-wrap;word-wrap:break-word}
</style></head>
<body><main><h1 dir="auto">${escapeHtml(title)}</h1><div class="sub">${escapeHtml(texts.header)}</div>
${rows.join('\n')}
</main></body></html>
`;
}

/** A name the file systems take: no slashes or marks they refuse */
export function exportFileName(title: string, format: ExportFormat, date = Date.now() / 1000) {
  const safe = (title || 'chat').replace(/[\\/:*?"<>|\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'chat';
  return `${safe} ${formatStamp(date).slice(0, 10)}.${format}`;
}
