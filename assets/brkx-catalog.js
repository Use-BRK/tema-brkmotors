/* Explorer X / native Shopify product links, progressive enhancement with max 24/page pagination. */
(() => {
  'use strict';
  if (window.BrkExplorerXCatalog) return;
  const instances = new WeakMap();
  const selector = '[data-brkx-catalog]';
  function init(root) {
    if (instances.has(root)) return;
    const controls = root.querySelector('[data-brkx-controls]');
    const filtersGroup = root.querySelector('[data-brkx-filters-group]');
    const grid = root.querySelector('[data-brkx-grid]');
    const pagination = root.querySelector('[data-brkx-pagination]');
    const buttons = [...root.querySelectorAll('[data-brkx-filter]')];
    let cards = [...root.querySelectorAll('[data-brkx-gender]')];
    const count = root.querySelector('[data-brkx-count]');
    const empty = root.querySelector('[data-brkx-empty]');
    const sticky = root.querySelector('[data-brkx-sticky]');
    const pageSize = Math.min(24, Math.max(1, Number(root.dataset.pageSize || 24)));
    let allPagesLoaded = !pagination;
    let loadingPagesPromise = null;
    let activeFilter = 'all';
    let currentClientPage = 1;

    function getOtherPageUrls() {
      if (!pagination) return [];
      const currentUrl = new URL(window.location.href);
      const currentPage = Number(currentUrl.searchParams.get('page') || 1);
      let maxPage = currentPage;
      pagination.querySelectorAll('a[href]').forEach(a => {
        try {
          const u = new URL(a.getAttribute('href'), window.location.origin);
          const p = Number(u.searchParams.get('page') || 1);
          if (p > maxPage) maxPage = p;
        } catch (_) {}
      });
      // Return URLs in ascending page order so the paired M|F order is preserved across all pages
      const urls = [];
      for (let p = 1; p <= maxPage; p++) {
        if (p === currentPage) continue;
        const u = new URL(window.location.href);
        u.hash = '';
        if (p === 1) u.searchParams.delete('page');
        else u.searchParams.set('page', String(p));
        urls.push({ page: p, url: u.toString() });
      }
      return urls;
    }

    async function ensureAllPagesLoaded() {
      if (allPagesLoaded) return;
      if (loadingPagesPromise) return loadingPagesPromise;
      const pageEntries = getOtherPageUrls();
      if (!pageEntries.length) {
        allPagesLoaded = true;
        return;
      }
      const currentUrl = new URL(window.location.href);
      const currentPage = Number(currentUrl.searchParams.get('page') || 1);
      loadingPagesPromise = (async () => {
        const fetched = await Promise.all(
          pageEntries.map(async entry => ({
            page: entry.page,
            html: await fetch(entry.url).then(r => (r.ok ? r.text() : '')).catch(() => '')
          }))
        );
        const parser = new DOMParser();
        const byPage = new Map();
        byPage.set(currentPage, [...cards]);
        for (const item of fetched) {
          if (!item.html) continue;
          const doc = parser.parseFromString(item.html, 'text/html');
          const pageCards = [...doc.querySelectorAll('[data-brkx-grid] [data-brkx-gender]')].map(c => document.importNode(c, true));
          byPage.set(item.page, pageCards);
        }
        const sortedPages = [...byPage.keys()].sort((a, b) => a - b);
        const seen = new Set();
        const frag = document.createDocumentFragment();
        for (const p of sortedPages) {
          for (const card of byPage.get(p)) {
            const href = card.querySelector('a')?.getAttribute('href');
            if (href && seen.has(href)) continue;
            if (href) seen.add(href);
            frag.appendChild(card);
          }
        }
        grid.innerHTML = '';
        grid.appendChild(frag);
        cards = [...grid.querySelectorAll('[data-brkx-gender]')];
        allPagesLoaded = true;
      })();
      return loadingPagesPromise;
    }

    function renderClientPagination(totalItems, page) {
      if (!pagination) return;
      const totalPages = Math.ceil(totalItems / pageSize);
      if (totalPages <= 1) {
        pagination.hidden = true;
        pagination.innerHTML = '';
        return;
      }
      pagination.hidden = false;
      const parts = [];
      if (page > 1) {
        parts.push(`<button type="button" class="brkx-page-btn" data-brkx-page="${page - 1}" aria-label="Página anterior">&larr; Anterior</button>`);
      }
      for (let p = 1; p <= totalPages; p++) {
        if (p === page) {
          parts.push(`<span class="brkx-page-btn is-current" aria-current="page">${p}</span>`);
        } else if (p === 1 || p === totalPages || Math.abs(p - page) <= 1) {
          parts.push(`<button type="button" class="brkx-page-btn" data-brkx-page="${p}" aria-label="Ir para página ${p}">${p}</button>`);
        } else if (p === page - 2 || p === page + 2) {
          parts.push(`<span class="brkx-page-btn is-ellipsis" aria-hidden="true">&hellip;</span>`);
        }
      }
      if (page < totalPages) {
        parts.push(`<button type="button" class="brkx-page-btn" data-brkx-page="${page + 1}" aria-label="Próxima página">Próxima &rarr;</button>`);
      }
      pagination.innerHTML = parts.join('');
    }

    function applyFilter(value, page = 1) {
      activeFilter = value;
      currentClientPage = page;
      const matching = cards.filter(card => {
        const gender = card.dataset.brkxGender;
        return value === 'all' || gender === value || gender === 'unissex';
      });
      const totalMatching = matching.length;
      if (allPagesLoaded) {
        const totalPages = Math.max(1, Math.ceil(totalMatching / pageSize));
        const safePage = Math.min(Math.max(1, page), totalPages);
        currentClientPage = safePage;
        const start = (safePage - 1) * pageSize;
        const end = start + pageSize;
        const visibleSet = new Set(matching.slice(start, end));
        for (const card of cards) card.hidden = !visibleSet.has(card);
        renderClientPagination(totalMatching, safePage);
        if (count) {
          const label = totalMatching === 1 ? count.dataset.singular : count.dataset.plural;
          count.textContent = totalPages > 1
            ? `${totalMatching} ${label} — página ${safePage} de ${totalPages}`
            : `${totalMatching} ${label}`;
        }
      } else {
        for (const card of cards) card.hidden = !matching.includes(card);
        if (count) {
          const totalAll = Number(count.dataset.total || totalMatching);
          const displayCount = value === 'all' ? totalAll : totalMatching;
          count.textContent = `${displayCount} ${displayCount === 1 ? count.dataset.singular : count.dataset.plural}`;
        }
      }
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.brkxFilter === value));
      if (empty) empty.hidden = totalMatching !== 0;
    }

    async function filter(value) {
      if (value !== 'all' && !allPagesLoaded) {
        if (count) count.textContent = 'Carregando...';
        for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.brkxFilter === value));
        await ensureAllPagesLoaded();
      }
      applyFilter(value, 1);
    }

    function handleClick(event) {
      const button = event.target.closest('[data-brkx-filter]');
      if (button && controls.contains(button)) filter(button.dataset.brkxFilter);
    }

    function handlePaginationClick(event) {
      const btn = event.target.closest('[data-brkx-page]');
      if (!btn || !pagination.contains(btn)) return;
      const targetPage = Number(btn.dataset.brkxPage);
      if (!Number.isFinite(targetPage)) return;
      applyFilter(activeFilter, targetPage);
      root.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    if (controls && grid) {
      controls.hidden = false;
      if (filtersGroup) filtersGroup.hidden = false;
      controls.addEventListener('click', handleClick);
      applyFilter('all', 1);
    }
    if (pagination) {
      pagination.addEventListener('click', handlePaginationClick);
    }
    let observer;
    if (sticky && grid && 'IntersectionObserver' in window) {
      // Display only above the catalog. Avoid covering products, footer and checkout.
      observer = new IntersectionObserver(([entry]) => {
        sticky.hidden = entry.isIntersecting || entry.boundingClientRect.top < 0;
      }, {threshold: 0});
      observer.observe(root);
    }
    instances.set(root, () => {
      if (controls) controls.removeEventListener('click', handleClick);
      if (pagination) pagination.removeEventListener('click', handlePaginationClick);
      if (observer) observer.disconnect();
      if (sticky) sticky.hidden = true;
      instances.delete(root);
    });
  }
  function scan(context) {
    if (context.matches && context.matches(selector)) init(context);
    context.querySelectorAll(selector).forEach(init);
  }
  function destroy(context) {
    if (context.matches && context.matches(selector)) instances.get(context)?.();
    context.querySelectorAll(selector).forEach(root => instances.get(root)?.());
  }
  window.BrkExplorerXCatalog = {scan};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => scan(document), {once:true});
  else scan(document);
  document.addEventListener('shopify:section:load', event => scan(event.target));
  document.addEventListener('shopify:section:unload', event => destroy(event.target));
})();
