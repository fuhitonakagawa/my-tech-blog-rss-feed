const fs = require('node:fs/promises');
const path = require('node:path');
const { gunzipSync } = require('node:zlib');

// Eleventy Image の生成名。未知の形式は削除候補にしない。
const thumbnailName = /^([A-Za-z0-9_-]{10})-\d+\.(?:avif|jpeg)$/;
const referencePattern = /([A-Za-z0-9_-]{10})-\d+\.(?:avif|jpeg)/g;

async function ensureDirectory(directory) {
  if (!(await fs.lstat(directory)).isDirectory()) throw new Error(`Expected directory: ${directory}`);
}

/** Save Feed Cache の後、公開用の public だけを整理する。 */
async function prunePublicThumbnails(publicDir, { dryRun = false } = {}) {
  const root = path.resolve(publicDir);
  const imageDir = path.join(root, 'images');
  const thumbnailDir = path.join(imageDir, 'feed-thumbnails');
  await ensureDirectory(root);
  let entries;
  try {
    await ensureDirectory(imageDir);
    await ensureDirectory(thumbnailDir);
    entries = await fs.readdir(thumbnailDir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return { removedFiles: 0, removedBytes: 0, referencedGroups: 0 };
    throw error;
  }
  const candidates = [];
  const groups = new Set();
  for (const entry of entries) {
    const match = thumbnailName.exec(entry.name);
    if (!entry.isFile() || !match) continue;
    candidates.push({ name: entry.name, group: match[1] });
    groups.add(match[1]);
  }
  const referenced = new Set();
  // HTMLだけでなく、RSS/Atom/JSON/CSS/JSなど公開ファイルを全走査。
  // gzipも展開する。読み込み失敗時は削除を始めない。
  async function scan(directory) {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (filename === thumbnailDir) continue;
      if (entry.isDirectory()) {
        await scan(filename);
      } else if (entry.isFile()) {
        let data = await fs.readFile(filename);
        if (data[0] === 0x1f && data[1] === 0x8b) data = gunzipSync(data);
        for (const match of data.toString('latin1').matchAll(referencePattern)) {
          if (groups.has(match[1])) referenced.add(match[1]);
        }
      } else {
        throw new Error(`Unexpected public entry: ${filename}`);
      }
    }
  }
  await scan(root);
  // 一つも見つからない場合は出力の形式変更・生成不備などを疑い、全削除を避ける。
  if (candidates.length > 0 && referenced.size === 0) {
    console.warn('[public-thumbnails] No recognized references; keeping all thumbnails');
    return { removedFiles: 0, removedBytes: 0, referencedGroups: 0 };
  }
  let removedFiles = 0;
  let removedBytes = 0;
  for (const candidate of candidates) {
    // 同じ画像IDの全サイズ・形式を保持する。
    if (referenced.has(candidate.group)) continue;
    const filename = path.join(thumbnailDir, candidate.name);
    const stat = await fs.lstat(filename);
    if (!stat.isFile()) throw new Error(`Expected regular file: ${filename}`);
    if (!dryRun) await fs.unlink(filename);
    removedFiles++;
    removedBytes += stat.size;
  }
  return { removedFiles, removedBytes, referencedGroups: referenced.size };
}

module.exports = { prunePublicThumbnails };

if (require.main === module) {
  // ワークフローでは公開ディレクトリ固定。キャッシュ本体には触れない。
  prunePublicThumbnails('public')
    .then((result) => console.log(`[public-thumbnails] ${JSON.stringify(result)}`))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
