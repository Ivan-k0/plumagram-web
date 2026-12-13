import {buildExport, exportFileName} from '@/plumagram/chatExportFormat';

const texts = {header: 'Сообщений: 2', forwarded: (n: string) => `Переслано от ${n}`};
const messages = [
  {date: Date.UTC(2026, 11, 13, 9, 5) / 1000, from: 'Иван', text: 'Привет <b>мир</b>', out: true},
  {date: Date.UTC(2026, 11, 13, 9, 6) / 1000, from: 'Клод', text: 'Фото, подпись', forwardedFrom: 'Канал'}
];

describe('PlumaGram: chat export', () => {
  test('plain text: a line per message with its time, sender and forward', () => {
    const txt = buildExport('txt', 'Клод TGX', messages, texts);
    expect(txt.startsWith('Клод TGX\nСообщений: 2\n\n')).toBe(true);
    expect(txt).toMatch(/\] Иван: Привет <b>мир<\/b>\n/);
    expect(txt).toMatch(/\] Клод: \[Переслано от Канал\] Фото, подпись\n/);
  });

  test('the page escapes the text and marks one\'s own', () => {
    const html = buildExport('html', 'A & B', messages, texts);
    expect(html).toContain('<title>A &amp; B</title>');
    expect(html).toContain('Привет &lt;b&gt;мир&lt;/b&gt;');
    expect(html).toContain('class="m out"');
    expect(html).toContain('prefers-color-scheme:dark');
  });

  test('a file name without the marks file systems refuse', () => {
    expect(exportFileName('a/b: "c"?', 'txt', Date.UTC(2026, 0, 2, 12) / 1000)).toBe('a b c 2026-01-02.txt');
    expect(exportFileName('', 'html', Date.UTC(2026, 0, 2, 12) / 1000)).toBe('chat 2026-01-02.html');
  });
});
