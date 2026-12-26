/**
 * GiftDrop — Liquid Glass Dynamic Island controller.
 *
 * Handles the modal mechanics shared by Game Details and More Settings:
 *  - explicit close button, backdrop click and Esc key
 *  - enter / exit transitions (transform + opacity)
 *  - focus capture, focus trap, inert app shell while open
 *  - in-place content swaps without resetting scroll or flickering
 */

const CLOSE_FALLBACK_MS = 340;
const X_ICON = `
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6 6 18"/>
  </svg>`;

export function createIsland({ backdrop, island, appShell = null, onClose = null } = {}) {
  if (!backdrop || !island) throw new Error('createIsland requires backdrop and island elements');

  let open = false;
  let closing = false;
  let kind = null;
  let closeTimer = 0;
  let bumpTimer = 0;
  let lastFocus = null;
  let closeHandler = typeof onClose === 'function' ? onClose : null;

  function focusableElements() {
    return Array.from(
      island.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.getClientRects().length > 0 && el.getAttribute('aria-hidden') !== 'true');
  }

  function setAppInert(value) {
    const shell = appShell || document.getElementById('app');
    if (!shell) return;
    if (value) shell.setAttribute('inert', '');
    else shell.removeAttribute('inert');
  }

  function buildContent(html, { labelledBy = 'islandHeading', onMount = null } = {}) {
    island.setAttribute('aria-labelledby', labelledBy || 'islandHeading');
    island.innerHTML = `
      <button type="button" class="island-close" data-island-close aria-label="Close dialog" title="Close (Esc)">
        ${X_ICON}
      </button>
      <div class="island-content">${html}</div>`;
    if (typeof onMount === 'function') {
      try {
        onMount(island);
      } catch (error) {
        console.error('GiftDrop island mount failed', error);
      }
    }
  }

  function clearTimers() {
    if (closeTimer) {
      window.clearTimeout(closeTimer);
      closeTimer = 0;
    }
  }

  function syncBodyClass(settingsOpen) {
    if (!document.body) return;
    document.body.classList.toggle('island-open', true);
    document.body.classList.toggle('island-open--settings', Boolean(settingsOpen));
  }

  function finishClose() {
    closeTimer = 0;
    if (open) return;
    closing = false;
    island.hidden = true;
    backdrop.hidden = true;
    island.className = 'island';
    backdrop.className = 'island-backdrop';
    island.innerHTML = '';
    kind = null;
    document.body.classList.remove('island-open', 'island-open--settings');
    setAppInert(false);
    if (lastFocus && lastFocus.isConnected && typeof lastFocus.focus === 'function') {
      try {
        lastFocus.focus({ preventScroll: true });
      } catch {
        // Element may be gone or not focusable anymore.
      }
    }
    lastFocus = null;
  }

  function openIsland({ kind: nextKind = 'dialog', html = '', className = '', labelledBy = 'islandHeading', onMount = null } = {}) {
    clearTimers();
    if (!open) {
      lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      kind = nextKind;
      // Restart the entrance transition even when reopening quickly.
      island.className = `island ${className || ''}`.trim();
      backdrop.className = 'island-backdrop';
      void island.offsetWidth;
    }
    open = true;
    closing = false;
    kind = nextKind;
    island.hidden = false;
    backdrop.hidden = false;
    island.className = `island ${className || ''}`.trim();
    backdrop.className = 'island-backdrop';
    buildContent(html, { labelledBy, onMount });
    syncBodyClass(nextKind === 'settings' || /\bisland--settings\b/.test(className || ''));
    setAppInert(true);
    // Force layout so the transition from the base state always runs.
    void island.offsetWidth;
    island.classList.add('is-open');
    backdrop.classList.add('is-open');
    requestAnimationFrame(() => {
      if (open) {
        try {
          island.focus({ preventScroll: true });
        } catch {
          // Ignore focus failures.
        }
      }
    });
  }

  /**
   * Replace the content of an already open island (for live state updates).
   * Keeps scroll position and does not replay the open transition.
   */
  function setContent(html, { className = null, labelledBy = 'islandHeading', onMount = null, bump = false } = {}) {
    if (!open) return;
    const oldContent = island.querySelector('.island-content');
    const scrollTop = oldContent ? oldContent.scrollTop : 0;
    const hadFocus = island.contains(document.activeElement);
    buildContent(html, { labelledBy, onMount });
    if (className != null) {
      island.className = `island ${className} is-open`.trim();
      syncBodyClass(/\bisland--settings\b/.test(className));
    }
    const newContent = island.querySelector('.island-content');
    if (newContent && scrollTop > 0) newContent.scrollTop = scrollTop;
    if (hadFocus && !island.contains(document.activeElement)) {
      try {
        island.focus({ preventScroll: true });
      } catch {
        // Ignore.
      }
    }
    if (bump) {
      island.classList.remove('island--bump');
      void island.offsetWidth;
      island.classList.add('island--bump');
      if (bumpTimer) window.clearTimeout(bumpTimer);
      bumpTimer = window.setTimeout(() => {
        island.classList.remove('island--bump');
        bumpTimer = 0;
      }, 560);
    }
  }

  function close(reason = 'api') {
    if (!open) return;
    open = false;
    closing = true;
    // Cancel any pending focus restore timer so it doesn't race.
    clearTimers();
    island.classList.remove('is-open', 'island--bump');
    backdrop.classList.remove('is-open');
    island.classList.add('is-closing');
    backdrop.classList.add('is-closing');
    setAppInert(false);
    if (closeHandler) {
      try {
        closeHandler(reason, kind);
      } catch (error) {
        console.error('GiftDrop island close handler failed', error);
      }
    }
    closeTimer = window.setTimeout(finishClose, CLOSE_FALLBACK_MS);
  }

  // Explicit close button (the one piece of island chrome owned by this module).
  island.addEventListener('click', (event) => {
    const closer = event.target instanceof Element ? event.target.closest('[data-island-close]') : null;
    if (closer) {
      event.preventDefault();
      close('button');
    }
  });

  // Backdrop click closes only when the backdrop itself is the target.
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close('backdrop');
  });

  // Esc closes, Tab is trapped inside the dialog.
  document.addEventListener(
    'keydown',
    (event) => {
      if (!open) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close('escape');
        return;
      }
      if (event.key === 'Tab') {
        const focusables = focusableElements();
        if (!focusables.length) {
          event.preventDefault();
          island.focus({ preventScroll: true });
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (event.shiftKey) {
          if (active === first || active === island || !island.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !island.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    },
    true,
  );

  return {
    open: openIsland,
    setContent,
    close,
    isOpen: () => open,
    getKind: () => kind,
    setOnClose(handler) {
      closeHandler = typeof handler === 'function' ? handler : null;
    },
  };
}