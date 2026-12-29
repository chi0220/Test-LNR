import { CheerioAPI, load as parseHTML } from 'cheerio';
import { fetchApi } from '@libs/fetch';
import { Plugin } from '@/types/plugin';
import { Filters, FilterTypes } from '@libs/filterInputs';
import { defaultCover } from '@libs/defaultCover';
import { NovelStatus } from '@libs/novelStatus';

class HjwzwPlugin implements Plugin.PluginBase {
  id = 'hjwzw';
  name = '黃金屋中文';
  icon = 'src/cn/hjwzw/icon.png';
  site = 'https://tw.hjwzw.com/';
  version = '1.0.0';

  private headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Referer: 'https://tw.hjwzw.com/',
  };

  filters = {
    channel: {
      type: FilterTypes.Picker,
      label: '分類',
      value: '全本',
      options: [
        { label: '全本', value: '全本' },
        { label: '玄幻', value: '玄幻' },
        { label: '仙俠', value: '仙俠' },
        { label: '都市', value: '都市' },
        { label: '言情', value: '言情' },
        { label: '歷史', value: '歷史' },
        { label: '軍事', value: '軍事' },
        { label: '遊戲', value: '游戲' },
        { label: '科幻', value: '科幻' },
        { label: '靈異', value: '靈異' },
      ],
    },
  } satisfies Filters;

  private normalizePath(rawHref: string): string {
    return rawHref.replace(this.site, '').replace(/^\/+/, '').trim();
  }

  private extractBookId(novelPath: string): string {
    const match = novelPath.match(/Book\/(?:Chapter\/)?(\d+)/i);
    return match ? match[1] : '';
  }

  private toAbsoluteUrl(rawUrl?: string): string {
    if (!rawUrl) return defaultCover;
    const trimmed = rawUrl.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return trimmed;
    }
    if (trimmed.startsWith('//')) {
      return `https:${trimmed}`;
    }
    return `${this.site}${trimmed.replace(/^\/+/, '')}`;
  }

  private parseNovelList($: CheerioAPI): Plugin.NovelItem[] {
    const novels: Plugin.NovelItem[] = [];
    const seen = new Set<string>();

    $('a[href*="/Book/"]').each((_, el) => {
      const link = $(el);
      const href = link.attr('href') || '';
      const match = href.match(/\/?Book\/(\d+)(?:\/)?$/i);
      if (!match) return;

      const path = `Book/${match[1]}`;
      if (seen.has(path)) return;

      const name = link.text().replace(/\s+/g, ' ').trim();
      if (!name || name.length > 60) return;

      const container = link.closest('tr, li, div');
      const imgSrc = container.find('img').first().attr('src');

      seen.add(path);
      novels.push({
        name,
        path,
        cover: this.toAbsoluteUrl(imgSrc),
      });
    });

    return novels;
  }

  async popularNovels(
    pageNo: number,
    { filters }: Plugin.PopularNovelsOptions<typeof this.filters>,
  ): Promise<Plugin.NovelItem[]> {
    const channel = filters?.channel?.value || '全本';
    const encodedChannel = encodeURIComponent(channel);
    // 黃金屋分類頁目前以第 1 頁為主，若網站支援分頁可視實際網址調整
    const url =
      pageNo <= 1
        ? `${this.site}channel/${encodedChannel}`
        : `${this.site}channel/${encodedChannel}_${pageNo}`;

    const body = await fetchApi(url, { headers: this.headers }).then(r =>
      r.text(),
    );
    const $ = parseHTML(body);
    return this.parseNovelList($);
  }

  async searchNovels(
    searchTerm: string,
    pageNo: number,
  ): Promise<Plugin.NovelItem[]> {
    const encoded = encodeURIComponent(searchTerm.trim());
    const url =
      pageNo <= 1
        ? `${this.site}List/${encoded}`
        : `${this.site}List/${encoded}_${pageNo}`;

    const body = await fetchApi(url, { headers: this.headers }).then(r =>
      r.text(),
    );
    const $ = parseHTML(body);
    return this.parseNovelList($);
  }

  async parseNovel(novelPath: string): Promise<Plugin.SourceNovel> {
    const cleanPath = this.normalizePath(novelPath);
    const bookId = this.extractBookId(cleanPath);
    const infoUrl = `${this.site}Book/${bookId || cleanPath}`;

    const body = await fetchApi(infoUrl, { headers: this.headers }).then(r =>
      r.text(),
    );
    const $ = parseHTML(body);
    const pageText = $('body').text();

    const rawTitle =
      $('h1').first().text().trim() ||
      $('title').text().split('/')[0].trim() ||
      '未命名小說';

    const coverEl = $('img[src*="book"], img[src*="cover"], img[src*="files"]').first();
    const authorMatch = pageText.match(/【作者】\s*([^\s【】]+)/);
    const tagMatch = pageText.match(/【標簽】\s*([^\n【】]+)/);
    const summaryMatch = pageText.match(/【內容簡介】([\s\S]*?)【目錄】/);

    const genres = tagMatch
      ? tagMatch[1]
          .replace(/更多標簽.*$/, '')
          .split('|')
          .map(t => t.trim())
          .filter(Boolean)
          .join(',')
      : '';

    const summary = summaryMatch
      ? summaryMatch[1].replace(/\s+\n/g, '\n').trim()
      : '';

    // 黃金屋完整章節目錄位於 /Book/Chapter/<bookId>
    const chapters: Plugin.ChapterItem[] = [];
    if (bookId) {
      const chapterListUrl = `${this.site}Book/Chapter/${bookId}`;
      const chBody = await fetchApi(chapterListUrl, {
        headers: this.headers,
      }).then(r => r.text());
      const $ch = parseHTML(chBody);
      const seenChapters = new Set<string>();

      $ch('a[href*="/Book/Read/"]').each((idx, el) => {
        const a = $ch(el);
        const href = a.attr('href') || '';
        const chPath = this.normalizePath(href);
        const chName = a.text().replace(/\s+/g, ' ').trim();
        if (!chPath || !chName || seenChapters.has(chPath)) return;

        seenChapters.add(chPath);
        chapters.push({
          name: chName,
          path: chPath,
          chapterNumber: chapters.length + 1 || idx + 1,
        });
      });
    }

    return {
      path: bookId ? `Book/${bookId}` : cleanPath,
      name: rawTitle,
      cover: this.toAbsoluteUrl(coverEl.attr('src')),
      author: authorMatch ? authorMatch[1].trim() : undefined,
      genres: genres || undefined,
      summary: summary || undefined,
      status: NovelStatus.Unknown,
      chapters,
    };
  }

  async parseChapter(chapterPath: string): Promise<string> {
    const cleanPath = this.normalizePath(chapterPath);
    const url = `${this.site}${cleanPath}`;

    const body = await fetchApi(url, { headers: this.headers }).then(r =>
      r.text(),
    );
    const $ = parseHTML(body);

    $('script, style, ins, iframe, .ad, .ads').remove();

    // 黃金屋內文通常位於字級較大或含最多段落文字的 div 區塊內，採用啟發式挑選避免版型微調失效
    let bestHtml = '';
    let bestScore = 0;

    $('div').each((_, el) => {
      const node = $(el);
      const style = (node.attr('style') || '').toLowerCase();
      const text = node.text().trim();

      if (text.length < 150) return;

      const childDivCount = node.find('div').length;
      if (childDivCount > 4) return;

      const hasReaderStyle =
        style.includes('font-size') || style.includes('line-height');
      const score = text.length + (hasReaderStyle ? 500 : 0) - childDivCount * 200;

      if (score > bestScore) {
        bestScore = score;
        bestHtml = node.html() || '';
      }
    });

    if (!bestHtml) {
      bestHtml = $('body').html() || '';
    }

    // 清除常見頁首頁尾提示文字
    return bestHtml
      .replace(/請記住本站域名[:：]?\s*黃金屋/g, '')
      .replace(/快捷鍵[:：]?[\s\S]*?返回書頁/g, '')
      .replace(/上一章\s*\|\s*.*?目錄\s*\|\s*下一章/g, '')
      .trim();
  }
}

export default new HjwzwPlugin();