/* BRK Motors | Explorer X: contador de lançamento e botão de ignição. */
(() => {
  'use strict';

  const TAG = 'brk-xpage-countdown';
  const ROOT = '.brk-xpage';
  const LINK = 'a.brk-xpage-ignition[data-cta]';
  const DEFAULT_LABEL = 'Ligue o Motor e Participe';
  const HINT_READY = 'TOQUE PARA GIRAR A CHAVE';
  const HINT_EMPTY = 'LINK A CONFIRMAR';

  if (customElements.get(TAG)) return;

  const isWhatsApp = (url) => /(^|\.)whatsapp\.com$|^wa\.me$/i.test(url.hostname);

  const setHint = (link, text) => {
    const hint = link.querySelector('[data-ignition-hint]');
    if (hint) hint.textContent = text;
  };

  const setLink = (link, url, label) => {
    if (!link) return;
    const dest = (url || '').trim();
    if (dest) {
      link.setAttribute('href', dest);
      link.removeAttribute('aria-disabled');
      link.removeAttribute('role');
    } else {
      link.removeAttribute('href');
      link.setAttribute('aria-disabled', 'true');
      link.setAttribute('role', 'link');
    }
    const labelEl = link.querySelector('[data-cta-label]');
    if (labelEl) labelEl.textContent = label || DEFAULT_LABEL;
    if (!link.classList.contains('is-ignited')) setHint(link, dest ? HINT_READY : HINT_EMPTY);
  };

  class Countdown extends HTMLElement {
    static get observedAttributes() {
      return ['data-deadline'];
    }

    connectedCallback() {
      this.start();
    }

    disconnectedCallback() {
      this.stop();
    }

    attributeChangedCallback() {
      if (this.isConnected && this.querySelector('[data-values]')) this.start();
    }

    stop() {
      if (this.interval) clearInterval(this.interval);
      this.interval = null;
    }

    start() {
      this.stop();
      const values = this.querySelector('[data-values]');
      const status = this.querySelector('[data-status]');
      if (!values || !status) return;

      const raw = (this.dataset.deadline || '').trim();
      const valid = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(raw);
      const deadline = valid ? Date.parse(raw) : NaN;
      const digits = ['days', 'hours', 'minutes', 'seconds'].map((key) => this.querySelector('[data-' + key + ']'));
      const link = this.closest(ROOT)?.querySelector(LINK);
      const access = link?.dataset.accessUrl || '';
      const label = link?.dataset.accessLabel || DEFAULT_LABEL;
      const launch = link?.dataset.launchUrl || '';
      const launchLabel = link?.dataset.launchLabel || 'Conheça a Explorer X';

      setLink(link, access, label);

      const message = (text) => {
        values.hidden = true;
        status.textContent = text;
        status.hidden = false;
      };

      if (!Number.isFinite(deadline)) {
        message('DATA A CONFIRMAR');
        return;
      }

      const update = () => {
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          message('LANÇAMENTO LIBERADO');
          if (launch) setLink(link, launch, launchLabel);
          this.stop();
          return false;
        }
        const total = Math.floor(remaining / 1000);
        const nums = [
          Math.floor(total / 86400),
          Math.floor((total % 86400) / 3600),
          Math.floor((total % 3600) / 60),
          total % 60,
        ];
        digits.forEach((el, i) => {
          if (!el) return;
          const text = String(nums[i]).padStart(2, '0');
          if (el.textContent !== text) el.textContent = text;
        });
        status.hidden = true;
        values.hidden = false;
        return true;
      };

      if (update()) this.interval = setInterval(update, 250);
    }
  }

  customElements.define(TAG, Countdown);

  const reset = (link) => {
    link.classList.remove('is-ignited');
    link.removeAttribute('aria-busy');
    const root = link.closest(ROOT);
    root?.classList.remove('is-ignited');
    root?.style.removeProperty('--brk-lamp-start');
    setHint(link, link.hasAttribute('href') ? HINT_READY : HINT_EMPTY);
  };

  document.addEventListener('click', (event) => {
    const link = event.target.closest?.(LINK);
    if (!link || event.defaultPrevented) return;

    if (
      !link.hasAttribute('href') ||
      link.getAttribute('aria-disabled') === 'true' ||
      link.classList.contains('is-ignited')
    ) {
      event.preventDefault();
      return;
    }

    // Cliques com modificadores (nova aba/janela) seguem o comportamento nativo do navegador.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    event.preventDefault();

    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const delay = reducedMotion ? 0 : Math.min(Math.max(parseInt(link.dataset.delay, 10) || 1500, 300), 5000);
    const root = link.closest(ROOT);
    const lamp = root?.querySelector('.brk-xpage__headlight');

    if (lamp && root) root.style.setProperty('--brk-lamp-start', getComputedStyle(lamp).opacity);
    link.classList.add('is-ignited');
    root?.classList.add('is-ignited');
    link.setAttribute('aria-busy', 'true');
    setHint(link, 'MOTOR LIGADO');

    const dest = new URL(link.href, location.href);
    const hintTimer = window.setTimeout(() => {
      if (link.classList.contains('is-ignited')) {
        setHint(link, isWhatsApp(dest) ? 'ABRINDO O WHATSAPP…' : 'ABRINDO…');
      }
    }, Math.round(delay * 0.55));

    window.setTimeout(() => {
      window.clearTimeout(hintTimer);
      if (!link.isConnected) return;
      // O destino é relido: o contador pode ter trocado o link durante a animação.
      if (!link.hasAttribute('href')) {
        reset(link);
        return;
      }
      const target = new URL(link.href, location.href);
      const samePage =
        target.origin === location.origin &&
        target.pathname === location.pathname &&
        target.search === location.search &&
        target.hash;
      if (samePage) {
        location.hash = target.hash;
        reset(link);
        return;
      }
      // Navegação na mesma aba: o navegador não bloqueia como pop-up e, no celular,
      // o link chat.whatsapp.com abre o aplicativo do WhatsApp.
      location.assign(target.href);
      // Caso o aplicativo seja aberto sem sair da página, o botão volta ao estado inicial.
      window.setTimeout(() => {
        if (document.visibilityState === 'visible' && link.isConnected) reset(link);
      }, 2500);
    }, delay);
  });

  // Ao voltar pelo histórico (bfcache), o botão retorna ao estado inicial.
  window.addEventListener('pageshow', () => document.querySelectorAll(LINK + '.is-ignited').forEach(reset));
})();
