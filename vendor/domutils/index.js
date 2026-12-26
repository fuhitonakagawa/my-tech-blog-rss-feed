// Cheerio のセレクターが使う domutils 3 の型判定関数を移転先から再公開する。
export * from 'domutils-upstream';
export { hasChildren, isCDATA, isComment, isDocument, isTag, isText } from 'domhandler';
