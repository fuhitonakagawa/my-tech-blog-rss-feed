import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import Parser from 'rss-parser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CustomRssParserItem } from '../../../src/feed/feed-crawler';
import { FeedGenerator } from '../../../src/feed/feed-generator';
import { FeedStorer } from '../../../src/feed/feed-storer';
import { logger } from '../../../src/feed/logger';
import { generateTranslatedFeeds } from '../../../src/feed/translation/translated-feed-generator';
import { FEED_SECTION_LIST } from '../../../src/resources/feed-info-list';
import {
  TRANSLATED_FEED_DEFINITION_LIST,
  type TranslatedFeedDefinition,
} from '../../../src/resources/translated-feed-list';
import { makeSourceItem } from '../../helpers/translation-fixtures';

const definitions: TranslatedFeedDefinition[] = [
  { id: 'ai-jp', title: 'AI - Translated Japanese', sourceSectionId: 'ai', sourceLanguage: 'en', targetLanguage: 'ja' },
  {
    id: 'aws-jp',
    title: 'AWS - Translated Japanese',
    sourceSectionId: 'aws',
    sourceLanguage: 'en',
    targetLanguage: 'ja',
  },
];

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('generateTranslatedFeeds', () => {
  it('任意の中国語カテゴリをzhで翻訳し、他言語の失敗と原文への変更を分離する', async () => {
    const chineseDefinition: TranslatedFeedDefinition = {
      id: 'research-zh-jp',
      title: 'Research translated',
      sourceSectionId: 'research-zh',
      sourceLanguage: 'zh',
      targetLanguage: 'ja',
    };
    const chinese = makeSourceItem({
      title: '机器人研究',
      sectionId: 'research-zh',
      sourceLanguage: 'zh',
      link: 'https://example.com/chinese',
    });
    const english = makeSourceItem();
    const source = [
      english,
      makeSourceItem({ title: 'Another', link: 'https://example.com/other', guid: 'other' }),
      chinese,
    ];
    const before = structuredClone(source);
    const budgets: unknown[] = [];
    const languages: string[] = [];
    const result = await generateTranslatedFeeds(
      source,
      [...definitions, chineseDefinition],
      new Map(),
      new Map(),
      (language, budget) => {
        budgets.push(budget);
        languages.push(language);
        return {
          translateItems: async (items, requested) => {
            expect(requested).toBe(language);
            if (language === 'en') throw new Error('English unavailable');
            return items.map((item) => ({ ...item, originalTitle: item.title, title: 'ロボット研究' }));
          },
        };
      },
    );
    expect(budgets[0]).toBe(budgets[1]);
    expect(languages).toEqual(['zh', 'en']);
    expect(JSON.parse(result.get('research-zh-jp')?.json ?? '').items[0]).toMatchObject({
      url: chinese.link,
      title: 'ロボット研究 | Source Blog',
    });
    expect(JSON.parse(result.get('ai-jp')?.json ?? '').items[0].title).toContain(english.title);
    expect(source).toEqual(before);
  });
  it('英語記事だけを翻訳し、カテゴリを分離して元の公開日時順で配信する', async () => {
    const items = [
      makeSourceItem({ title: 'Old', link: 'https://example.com/old' }),
      makeSourceItem({ title: 'New', link: 'https://example.com/new', isoDate: '2026-09-21T12:00:00.000Z' }),
      makeSourceItem({ title: 'AWS', sectionId: 'aws', link: 'https://example.com/aws' }),
      makeSourceItem({ title: '日本語', sourceLanguage: 'ja' }),
      makeSourceItem({ title: '机器人新闻', sourceLanguage: 'zh' }),
      makeSourceItem({ title: 'Mixed', sourceLanguage: 'mixed' }),
      makeSourceItem({ title: 'Unknown', sourceLanguage: 'unknown' }),
      makeSourceItem({ title: 'Other section', sectionId: 'zenn' }),
    ];
    const before = structuredClone(items);
    const translateItems = vi.fn(
      async (source: readonly CustomRssParserItem[]): Promise<CustomRssParserItem[]> =>
        source.map((item) => ({ ...item, originalTitle: item.title, title: `翻訳:${item.title}`, summary: '概要' })),
    );
    const result = await generateTranslatedFeeds(items, definitions, new Map(), new Map(), () => ({ translateItems }));
    expect(translateItems).toHaveBeenCalledTimes(1);
    expect(translateItems.mock.calls[0][0].map((item) => item.title)).toEqual(['Old', 'New', 'AWS']);
    const ai = JSON.parse(result.get('ai-jp')?.json ?? '');
    const aws = JSON.parse(result.get('aws-jp')?.json ?? '');
    expect(ai.title).toBe('AI - Translated Japanese｜企業テックブログRSS');
    expect(result.get('ai-jp')?.rss).toContain('<language>ja</language>');
    expect(ai.items.map((item: { title: string }) => item.title)).toEqual([
      '翻訳:New | Source Blog',
      '翻訳:Old | Source Blog',
    ]);
    expect(ai.items[0]).toMatchObject({
      id: 'source-guid',
      url: items[1].link,
      date_published: items[1].isoDate,
      _custom: {
        originalTitle: 'New',
        translatedTitle: '翻訳:New',
        blogTitle: 'Source Blog',
        blogLink: items[1].blogLink,
      },
    });
    expect(aws.items).toHaveLength(1);
    expect(items).toEqual(before);
    const rss = await new Parser().parseString(result.get('ai-jp')?.rss ?? '');
    expect(rss.items).toHaveLength(2);
    expect(rss.items[0].guid).toBe('source-guid');
    expect(rss.items[0].link).toBe(items[1].link);
  });

  it('日本語のHacker Newsは再翻訳せず、既存の購読URL・記事ID・公開日時を維持する', async () => {
    const id = 'hacker-news-translated-jp';
    const definition = TRANSLATED_FEED_DEFINITION_LIST.find((feed) => feed.id === id);
    if (!definition) throw new Error('Hacker Newsの派生定義がありません');
    const section = FEED_SECTION_LIST.find((feed) => feed.id === definition.sourceSectionId);
    const language = section?.feedInfoList[0]?.language;
    expect(language).toBe('ja');
    expect(definition.sourceLanguage).toBe('ja');
    const item = makeSourceItem({
      sectionId: definition.sourceSectionId,
      sourceLanguage: language,
      title: 'ループエンジニアリングの原則',
      summary: '公開済みの日本語概要です',
    });
    const items = [item, makeSourceItem({ ...item, sourceLanguage: 'en', link: 'https://example.com/other' })];
    const createService = vi.fn();
    const generated = await generateTranslatedFeeds(items, [definition], new Map(), new Map(), createService);
    expect(createService).not.toHaveBeenCalled();
    const result = generated.get(id);
    expect(result?.rss).toContain('/rss/hacker-news-jp/feeds/rss.xml');
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'hn-feed-'));
    try {
      const storer = new FeedStorer();
      const output = path.join(directory, 'hacker-news-jp', 'feeds/rss.xml');
      await storer.storeSectionFeeds(generated, directory);
      const clean = await fs.readFile(output, 'utf-8');
      await fs.writeFile(output, clean.replace(item.title ?? '', '以前の誤訳'));
      await storer.storeSectionFeeds(generated, directory);
      const warm = await fs.readFile(output, 'utf-8');
      expect(warm).toBe(clean);
      const rss = await new Parser().parseString(warm);
      expect(rss.items).toHaveLength(1);
      expect(rss.items[0]).toMatchObject({
        guid: item.guid,
        isoDate: item.isoDate,
        link: item.link,
        title: `${item.title} | ${item.blogTitle}`,
        content: item.summary,
      });
      expect(JSON.parse(result?.json ?? '').items[0]._custom).not.toHaveProperty('translatedTitle');
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });

  it('翻訳器の初期化失敗でも全記事を原文で配信する', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const results = await generateTranslatedFeeds([makeSourceItem()], definitions, new Map(), new Map(), () => {
      throw new Error('model missing');
    });
    const ai = JSON.parse(results.get('ai-jp')?.json ?? '');
    expect(ai.items[0].title).toBe('New API | Source Blog');
    expect(ai.items[0]._custom.originalTitle).toBe('New API');
  });

  it('対象記事がないカテゴリも空の有効なフィードを出力する', async () => {
    const createService = vi.fn();
    const results = await generateTranslatedFeeds([], definitions, new Map(), new Map(), createService);
    expect(results.size).toBe(2);
    expect(createService).not.toHaveBeenCalled();
    for (const result of results.values()) {
      expect((await new Parser().parseString(result.rss)).items).toEqual([]);
      expect((await new Parser().parseString(result.atom)).items).toEqual([]);
    }
  });

  it('翻訳専用ルートの再生成で通常フィードの内容や保存先を変更しない', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-28T00:00:00Z'));
    const items = [makeSourceItem()];
    const originalGenerator = new FeedGenerator();
    const meta = {
      title: 'Original',
      description: 'Original',
      pageUrl: 'https://example.com/',
      feedUrls: {
        rss: 'https://example.com/rss.xml',
        atom: 'https://example.com/atom.xml',
        json: 'https://example.com/feed.json',
      },
    };
    const before = originalGenerator.generateFeeds(items, new Map(), new Map(), 200, 500, meta).feedDistributionSet;
    const translated = await generateTranslatedFeeds(items, definitions, new Map(), new Map(), () => ({
      translateItems: async (source) => source.map((item) => ({ ...item, originalTitle: item.title, title: '翻訳' })),
    }));
    const after = originalGenerator.generateFeeds(items, new Map(), new Map(), 200, 500, meta).feedDistributionSet;
    expect(after).toEqual(before);
    expect(after.json).not.toContain('translatedTitle');
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'translated-output-'));
    try {
      const storer = new FeedStorer();
      const sectionsDirectory = path.join(directory, 'section-feeds');
      const translatedDirectory = path.join(directory, 'translated-feeds');
      await storer.storeSectionFeeds(new Map([['ai', before]]), sectionsDirectory);
      await storer.storeSectionFeeds(translated, translatedDirectory);
      expect(await fs.readdir(sectionsDirectory)).toEqual(['ai']);
      expect((await fs.readdir(translatedDirectory)).sort()).toEqual(['ai-jp', 'aws-jp']);
      expect(await fs.readFile(path.join(translatedDirectory, 'ai-jp/feeds/rss.xml'), 'utf-8')).toBe(
        translated.get('ai-jp')?.rss,
      );
      await storer.storeSectionFeeds(new Map(), translatedDirectory);
      await expect(fs.access(translatedDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await fs.readFile(path.join(sectionsDirectory, 'ai/feeds/rss.xml'), 'utf-8')).toBe(before.rss);
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });
});
