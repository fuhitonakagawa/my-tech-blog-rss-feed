import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { prunePublicThumbnails } = require('../../.github/scripts/prune-public-thumbnails.cjs');
let root: string;
let publicDir: string;
const thumbnailDir = 'images/feed-thumbnails';
const variants = ['256.jpeg', '256.avif', '512.jpeg', '512.avif'];

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'public-thumbnails-'));
  publicDir = path.join(root, 'public');
  await fs.mkdir(path.join(publicDir, thumbnailDir), { recursive: true });
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const write = async (relativePath: string, content: string | Buffer) => {
  const filename = path.join(publicDir, relativePath);
  await fs.mkdir(path.dirname(filename), { recursive: true });
  await fs.writeFile(filename, content);
};
const image = (id: string, variant = '256.jpeg') => `${thumbnailDir}/${id}-${variant}`;
const makeGroup = async (id: string) => {
  for (const variant of variants) await write(image(id, variant), 'img');
};

it('HTML・RSS・gzip JSONの参照がある画像は全形式を残し、未参照画像だけを除く', async () => {
  for (const id of ['HtmlHash01', 'FeedHash02', 'GzipHash03', 'Unused0004']) await makeGroup(id);
  const html = `<picture><source srcset="/${image('HtmlHash01', '512.avif')} 512w"></picture>`;
  const rss = `<url>https://example.com/project/${image('FeedHash02')}</url>`;
  const gzip = gzipSync(JSON.stringify({ image: `../../${image('GzipHash03')}` }));
  await write('blogs/a/index.html', html);
  await write('feeds/rss.xml', rss);
  await write('feeds/feed.json.gz', gzip);
  await write(`${thumbnailDir}/unknown-format.png`, 'keep');
  await write('images/feed-icons/Unused0004-256.jpeg', 'icon');
  await fs.writeFile(path.join(root, 'cache-file'), 'cache');

  const result = await prunePublicThumbnails(publicDir);
  expect(result).toEqual({ removedFiles: 4, removedBytes: 12, referencedGroups: 3 });
  for (const id of ['HtmlHash01', 'FeedHash02', 'GzipHash03']) {
    for (const variant of variants) {
      await expect(fs.readFile(path.join(publicDir, image(id, variant)), 'utf8')).resolves.toBe('img');
    }
  }
  for (const variant of variants) {
    await expect(fs.access(path.join(publicDir, image('Unused0004', variant)))).rejects.toThrow();
  }
  await expect(fs.readFile(path.join(publicDir, 'blogs/a/index.html'), 'utf8')).resolves.toBe(html);
  await expect(fs.readFile(path.join(publicDir, 'feeds/rss.xml'), 'utf8')).resolves.toBe(rss);
  await expect(fs.readFile(path.join(publicDir, 'feeds/feed.json.gz'))).resolves.toEqual(gzip);
  await expect(fs.readFile(path.join(publicDir, `${thumbnailDir}/unknown-format.png`), 'utf8')).resolves.toBe('keep');
  await expect(fs.readFile(path.join(publicDir, 'images/feed-icons/Unused0004-256.jpeg'), 'utf8')).resolves.toBe(
    'icon',
  );
  await expect(fs.readFile(path.join(root, 'cache-file'), 'utf8')).resolves.toBe('cache');
});

it('参照が一つも検出できない場合は全サムネイルを残す', async () => {
  await makeGroup('Unused0004');
  await write('index.html', '<html></html>');
  const result = await prunePublicThumbnails(publicDir);
  expect(result.removedFiles).toBe(0);
  expect(await fs.readdir(path.join(publicDir, thumbnailDir))).toHaveLength(4);
});

it('gzipの破損時は削除前に失敗する', async () => {
  await makeGroup('HtmlHash01');
  await makeGroup('Unused0004');
  await write('index.html', image('HtmlHash01'));
  await write('feeds/feed.json.gz', Buffer.from([0x1f, 0x8b, 0x00]));
  await expect(prunePublicThumbnails(publicDir)).rejects.toThrow();
  expect(await fs.readdir(path.join(publicDir, thumbnailDir))).toHaveLength(8);
});

it('公開ディレクトリの外へのシンボリックリンクをたどらない', async () => {
  await makeGroup('HtmlHash01');
  await makeGroup('Unused0004');
  await write('index.html', image('HtmlHash01'));
  await fs.symlink(root, path.join(publicDir, 'external'));
  await expect(prunePublicThumbnails(publicDir)).rejects.toThrow('Unexpected public entry');
  expect(await fs.readdir(path.join(publicDir, thumbnailDir))).toHaveLength(8);
});

it('本番とCIは全画像のキャッシュ保存後に同じ整理手順を実行する', async () => {
  for (const workflow of ['generate-feed.yml', 'ci.yml']) {
    const source = await fs.readFile(path.join('.github/workflows', workflow), 'utf8');
    const cacheSave = source.indexOf('uses: ./.github/actions/save-feed-cache');
    const prune = source.indexOf('run: node .github/scripts/prune-public-thumbnails.cjs');
    expect(cacheSave).toBeGreaterThan(-1);
    expect(prune).toBeGreaterThan(cacheSave);
    if (workflow === 'generate-feed.yml') expect(source.indexOf('name: Upload site')).toBeGreaterThan(prune);
  }
});
