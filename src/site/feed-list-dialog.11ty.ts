import { feedListDialogPath, renderFeedListDialog } from './_includes/components/feed-list-dialog';

export const data = {
  permalink: `/${feedListDialogPath}`,
  eleventyExcludeFromCollections: true,
};

/** カテゴリ一覧は全ページで共用し、購読RSSや履歴の出力は変更しない。 */
export function render(): string {
  return renderFeedListDialog({ url: '/' });
}
