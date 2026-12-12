// @ts-check
const elemFeedListDialog = document.getElementById('feed-list-dialog');
const elemFeedListButton = document.querySelector('.ui-feed-list-button');

if (elemFeedListDialog instanceof HTMLDialogElement && elemFeedListButton instanceof HTMLButtonElement) {
  const source = elemFeedListDialog.dataset.feedListSource;
  const body = elemFeedListDialog.querySelector('.ui-feed-list-dialog__body');
  /** @type {Promise<void> | undefined} */
  let loadPromise;

  /**
   * 最初に開いたときだけ共通HTMLを読み込み、相対リンクを共通ファイル基準にする。
   * @param {string} sourcePath 共通HTMLのパス。
   * @param {Element} target 一覧を挿入する要素。
   */
  async function loadFeedList(sourcePath, target) {
    const url = new URL(sourcePath, document.baseURI);
    const response = await fetch(url, { mode: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const contents = new DOMParser()
      .parseFromString(await response.text(), 'text/html')
      .querySelector('.ui-feed-list-dialog__body');
    if (!contents?.querySelector('details')) throw new Error('登録フィード一覧がありません');

    const currentPath = window.location.pathname.replace(/index\.html$/, '');
    for (const link of contents.querySelectorAll('a[href]')) {
      const href = link.getAttribute('href');
      if (!href) continue;
      const resolved = new URL(href, url);
      link.setAttribute('href', resolved.href);
      if (link.classList.contains('ui-feed-list-dialog__page-link') && resolved.pathname === currentPath) {
        const section = link.closest('details');
        if (section) section.setAttribute('open', '');
      }
    }
    target.replaceChildren(...Array.from(contents.childNodes));
  }

  elemFeedListButton.addEventListener('click', () => {
    elemFeedListDialog.showModal();
    document.body.classList.add('ui-modal-open');
    elemFeedListButton.setAttribute('aria-expanded', 'true');
    if (source && body && !loadPromise) {
      const status = body.querySelector('[role="status"]');
      if (status) status.textContent = '取得元の一覧を読み込み中です。';
      loadPromise = loadFeedList(source, body).catch(() => {
        if (status) status.textContent = '一覧を読み込めませんでした。閉じてから、もう一度開いてください。';
        loadPromise = undefined;
      });
    }
  });

  elemFeedListDialog.querySelector('.ui-feed-list-dialog__close')?.addEventListener('click', () => {
    elemFeedListDialog.close();
  });

  elemFeedListDialog.addEventListener('click', (event) => {
    if (event.target !== elemFeedListDialog) return;
    const rect = elemFeedListDialog.getBoundingClientRect();
    if (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    ) {
      elemFeedListDialog.close();
    }
  });

  elemFeedListDialog.addEventListener('close', () => {
    document.body.classList.remove('ui-modal-open');
    elemFeedListButton.setAttribute('aria-expanded', 'false');
    elemFeedListButton.focus();
  });
}
