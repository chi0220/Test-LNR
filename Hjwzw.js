```javascript
'use strict';
Object.defineProperty(exports, '__esModule', { value: true });

var cheerio = require('cheerio');
var fetchLib = require('@libs/fetch');
var fetchApi = fetchLib.fetchApi;

var DEFAULT_COVER = 'https://tw.hjwzw.com/favicon.ico';

function HjwzwPlugin() {
  this.id = 'hjwzw';
  this.name = '黃金屋中文';
  this.icon = 'https://tw.hjwzw.com/favicon.ico';
  this.site = 'https://tw.hjwzw.com/';
  this.version = '1.0.1';
  this.headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Referer: 'https://tw.hjwzw.com/',
  };
  this.filters = {
    channel: {
      type: 'Picker',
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
  };
}

HjwzwPlugin.prototype.normalizePath = function (rawHref) {
  return String(rawHref || '')
    .replace(this.site, '')
    .replace(/^\/+/, '')
    .trim();
};

HjwzwPlugin.prototype.extractBookId = function (novelPath) {
  var match = String(novelPath || '').match(/Book\/(?:Chapter\/)?(\d+)/i);
  return match ? match[1] : '';
};

HjwzwPlugin.prototype.toAbsoluteUrl = function (rawUrl) {
  if (!rawUrl) return DEFAULT_COVER;
  var trimmed = String(rawUrl).trim();
  if (trimmed.indexOf('http://') === 0 || trimmed.indexOf('https://') === 0) {
    return trimmed;
  }
  if (trimmed.indexOf('//') === 0) {
    return 'https:' + trimmed;
  }
  return this.site + trimmed.replace(/^\/+/, '');
};

HjwzwPlugin.prototype.parseNovelList = function ($) {
  var self = this;
  var novels = [];
  var seen = {};

  $('a[href*="/Book/"]').each(function (_, el) {
    var link = $(el);
    var href = link.attr('href') || '';
    var match = href.match(/\/?Book\/(\d+)(?:\/)?$/i);
    if (!match) return;

    var path = 'Book/' + match[1];
    if (seen[path]) return;

    var name = link.text().replace(/\s+/g, ' ').trim();
    if (!name || name.length > 60) return;

    var container = link.closest('tr, li, div');
    var imgSrc = container.find('img').first().attr('src');

    seen[path] = true;
    novels.push({
      name: name,
      path: path,
      cover: self.toAbsoluteUrl(imgSrc),
    });
  });

  return novels;
};

HjwzwPlugin.prototype.popularNovels = function (pageNo, options) {
  var self = this;
  var filters = options && options.filters;
  var channel =
    (filters && filters.channel && filters.channel.value) || '全本';
  var encodedChannel = encodeURIComponent(channel);
  var url =
    pageNo <= 1
      ? this.site + 'channel/' + encodedChannel
      : this.site + 'channel/' + encodedChannel + '_' + pageNo;

  return fetchApi(url, { headers: this.headers })
    .then(function (r) {
      return r.text();
    })
    .then(function (body) {
      var $ = cheerio.load(body);
      return self.parseNovelList($);
    });
};

HjwzwPlugin.prototype.searchNovels = function (searchTerm, pageNo) {
  var self = this;
  var encoded = encodeURIComponent(String(searchTerm || '').trim());
  var url =
    pageNo <= 1
      ? this.site + 'List/' + encoded
      : this.site + 'List/' + encoded + '_' + pageNo;

  return fetchApi(url, { headers: this.headers })
    .then(function (r) {
      return r.text();
    })
    .then(function (body) {
      var $ = cheerio.load(body);
      return self.parseNovelList($);
    });
};

HjwzwPlugin.prototype.parseNovel = function (novelPath) {
  var self = this;
  var cleanPath = this.normalizePath(novelPath);
  var bookId = this.extractBookId(cleanPath);
  var infoUrl = this.site + 'Book/' + (bookId || cleanPath);

  return fetchApi(infoUrl, { headers: this.headers })
    .then(function (r) {
      return r.text();
    })
    .then(function (body) {
      var $ = cheerio.load(body);
      var pageText = $('body').text();

      var rawTitle =
        $('h1').first().text().trim() ||
        $('title').text().split('/')[0].trim() ||
        '未命名小說';

      var coverEl = $(
        'img[src*="book"], img[src*="cover"], img[src*="files"]',
      ).first();
      var authorMatch = pageText.match(/【作者】\s*([^\s【】]+)/);
      var tagMatch = pageText.match(/【標簽】\s*([^\n【】]+)/);
      var summaryMatch = pageText.match(/【內容簡介】([\s\S]*?)【目錄】/);

      var genres = '';
      if (tagMatch && tagMatch[1]) {
        var parts = tagMatch[1].replace(/更多標簽.*$/, '').split('|');
        var cleanTags = [];
        for (var i = 0; i < parts.length; i++) {
          var t = parts[i].trim();
          if (t) cleanTags.push(t);
        }
        genres = cleanTags.join(',');
      }

      var summary = summaryMatch
        ? summaryMatch[1].replace(/\s+\n/g, '\n').trim()
        : '';

      var novel = {
        path: bookId ? 'Book/' + bookId : cleanPath,
        name: rawTitle,
        cover: self.toAbsoluteUrl(coverEl.attr('src')),
        author: authorMatch ? authorMatch[1].trim() : undefined,
        genres: genres || undefined,
        summary: summary || undefined,
        status: 'Unknown',
        chapters: [],
      };

      if (!bookId) {
        return novel;
      }

      var chapterListUrl = self.site + 'Book/Chapter/' + bookId;
      return fetchApi(chapterListUrl, { headers: self.headers })
        .then(function (r) {
          return r.text();
        })
        .then(function (chBody) {
          var $ch = cheerio.load(chBody);
          var seenChapters = {};
          var chapters = [];

          $ch('a[href*="/Book/Read/"]').each(function (_, el) {
            var a = $ch(el);
            var href = a.attr('href') || '';
            var chPath = self.normalizePath(href);
            var chName = a.text().replace(/\s+/g, ' ').trim();
            if (!chPath || !chName || seenChapters[chPath]) return;

            seenChapters[chPath] = true;
            chapters.push({
              name: chName,
              path: chPath,
              chapterNumber: chapters.length + 1,
            });
          });

          novel.chapters = chapters;
          return novel;
        });
    });
};

HjwzwPlugin.prototype.parseChapter = function (chapterPath) {
  var cleanPath = this.normalizePath(chapterPath);
  var url = this.site + cleanPath;

  return fetchApi(url, { headers: this.headers })
    .then(function (r) {
      return r.text();
    })
    .then(function (body) {
      var $ = cheerio.load(body);
      $('script, style, ins, iframe, .ad, .ads').remove();

      var bestHtml = '';
      var bestScore = 0;

      $('div').each(function (_, el) {
        var node = $(el);
        var style = String(node.attr('style') || '').toLowerCase();
        var text = node.text().trim();

        if (text.length < 150) return;

        var childDivCount = node.find('div').length;
        if (childDivCount > 4) return;

        var hasReaderStyle =
          style.indexOf('font-size') !== -1 ||
          style.indexOf('line-height') !== -1;
        var score =
          text.length + (hasReaderStyle ? 500 : 0) - childDivCount * 200;

        if (score > bestScore) {
          bestScore = score;
          bestHtml = node.html() || '';
        }
      });

      if (!bestHtml) {
        bestHtml = $('body').html() || '';
      }

      return bestHtml
        .replace(/請記住本站域名[:：]?\s*黃金屋/g, '')
        .replace(/快捷鍵[:：]?[\s\S]*?返回書頁/g, '')
        .replace(/上一章\s*\|\s*.*?目錄\s*\|\s*下一章/g, '')
        .trim();
    });
};

exports.default = new HjwzwPlugin();
```
