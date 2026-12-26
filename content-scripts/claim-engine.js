/**
 * GiftDrop — shared hybrid claim engine (injected with chrome.scripting).
 *
 * Safety rules baked in:
 *   - Never type credentials, solve CAPTCHAs, or ask for 2FA codes.
 *   - Pause on login wall / 2FA / CAPTCHA / age gate and report action_required.
 *   - Before any order-confirming click, require a visible $0.00 total.
 *   - Never click a purchase CTA unless the page confirms a free / 100%-off listing.
 *   - After a blocker fallback, keep watching locally: if the blocker clears,
 *     tell the service worker it may resume, or report success if the user
 *     finished the claim manually.
 *   - The same engine runs in every frame. Sub-frames never report a final
 *     "controls not found" failure; only the top frame does that.
 */
(() => {
  'use strict';

  if (globalThis.__giftdropClaimEngine && globalThis.__giftdropClaimEngine.installed) return;

  const FALLBACK_WATCH_MS = 15 * 60 * 1000;
  const DEFAULT_DOM_MISMATCH = "We couldn't find the expected claim controls on this store page. The layout may have changed, or the offer may have ended.";
  const IS_TOP_FRAME = (() => {
    try {
      return window.top === window;
    } catch {
      return false;
    }
  })();
  const REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/g;
  const INVISIBLE_CHARS = /[\u200B-\u200D\uFEFF]/g;

  class ClaimBlock extends Error {
    constructor(reason, message) {
      super(message || 'Claim paused');
      this.name = 'ClaimBlock';
      this.claimBlock = true;
      this.reason = reason || 'dom_mismatch';
    }
  }

  let config = null;
  let activeRun = null;
  let fallbackWatch = null;
  let lastProgress = { key: '', at: 0 };

  const norm = (value) =>
    String(value == null ? '' : value)
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // -------------------------------------------------------------------------
  // Bilingual label matching (English + Thai) and same-origin iframe search
  // -------------------------------------------------------------------------

  function normalizeLabel(value) {
    return norm(String(value == null ? '' : value).replace(INVISIBLE_CHARS, '')).toLowerCase();
  }

  function labelVariants(value) {
    const base = normalizeLabel(value);
    const compact = base.replace(/\s+/g, '');
    return compact === base || !compact ? [base] : [base, compact];
  }

  /**
   * Turn a keyword array (or single keyword) into a case-insensitive exact
   * matcher. Whitespace is ignored so Thai labels split across spans/newlines
   * still match, e.g. "รับ\nเกม" -> "รับเกม".
   */
  function keywordRegex(keywords, { exact = true } = {}) {
    const list = (Array.isArray(keywords) ? keywords : [keywords])
      .map(normalizeLabel)
      .filter(Boolean);
    const expanded = new Set();
    for (const item of list) {
      expanded.add(item);
      expanded.add(item.replace(/\s+/g, ''));
    }
    const parts = Array.from(expanded)
      .sort((a, b) => b.length - a.length)
      .map((item) => item.replace(REGEX_SPECIALS, '\\$&'));
    if (!parts.length) return /$^/;
    return new RegExp(exact ? `^(?:${parts.join('|')})$` : `(?:${parts.join('|')})`, 'i');
  }

  function toLabelMatcher(matcher) {
    if (typeof matcher === 'function') return (label, el) => Boolean(matcher(label, el));
    if (Array.isArray(matcher)) {
      const regex = keywordRegex(matcher);
      return (label) => labelVariants(label).some((variant) => regex.test(variant));
    }
    if (matcher instanceof RegExp) {
      return (label) => labelVariants(label).some((variant) => {
        matcher.lastIndex = 0;
        return matcher.test(variant) || matcher.test(normalizeLabel(label));
      });
    }
    if (typeof matcher === 'string' && matcher) {
      const regex = keywordRegex([matcher]);
      return (label) => labelVariants(label).some((variant) => regex.test(variant));
    }
    return () => false;
  }

  function textOf(el) {
    if (!el) return '';
    let inner = '';
    try {
      inner = typeof el.innerText === 'string' ? el.innerText : typeof el.textContent === 'string' ? el.textContent : '';
    } catch {
      inner = '';
    }
    const aria = typeof el.getAttribute === 'function' ? el.getAttribute('aria-label') || '' : '';
    const value = typeof el.value === 'string' ? el.value : '';
    return norm(inner || aria || value);
  }

  /**
   * Collection of roots to search: the given document/element plus every
   * same-origin iframe document we can reach. Cross-origin frames are handled
   * by the engine instance injected into that frame (allFrames: true).
   */
  function searchRoots(root = document) {
    const roots = [];
    const seen = new Set();
    const visit = (node) => {
      if (!node || seen.has(node)) return;
      seen.add(node);
      roots.push(node);
      for (const frame of safeQueryAll(node, 'iframe, frame')) {
        try {
          const doc = frame.contentDocument;
          if (doc && !seen.has(doc)) visit(doc);
        } catch {
          // Cross-origin frame: its own injected engine owns that document.
        }
      }
    };
    visit(root);
    return roots;
  }

  function bodyText() {
    const parts = [];
    const visitDoc = (doc, seen) => {
      if (!doc || seen.has(doc)) return;
      seen.add(doc);
      try {
        const text = doc.body && typeof doc.body.innerText === 'string' ? doc.body.innerText : '';
        if (text) parts.push(text);
      } catch {
        // Ignore transient frame access errors.
      }
      for (const frame of safeQueryAll(doc, 'iframe, frame')) {
        try {
          const child = frame.contentDocument;
          if (child) visitDoc(child, seen);
        } catch {
          // Cross-origin: the frame's own engine reports for itself.
        }
      }
    };
    visitDoc(document, new Set());
    return parts.join('\n');
  }

  function isVisible(el) {
    // nodeType check (not `instanceof Element`) so elements inside a
    // same-origin iframe (a different JS realm) are handled correctly.
    if (!el || el.nodeType !== 1 || typeof el.getBoundingClientRect !== 'function') return false;
    try {
      const view = (el.ownerDocument && el.ownerDocument.defaultView) || window;
      const style = view.getComputedStyle(el);
      if (!style || style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      if (el.closest('[hidden], [aria-hidden="true"]')) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 1 && rect.height > 1;
    } catch {
      return false;
    }
  }

  function safeQueryAll(root, selector) {
    try {
      return Array.from((root || document).querySelectorAll(selector));
    } catch {
      return [];
    }
  }

  function visibleOne(selector, root = document) {
    for (const scope of searchRoots(root)) {
      const found = safeQueryAll(scope, selector).find(isVisible);
      if (found) return found;
    }
    return null;
  }

  function matchesAnyRegex(text, patterns) {
    for (const pattern of patterns || []) {
      if (pattern instanceof RegExp && pattern.test(text)) return true;
    }
    return false;
  }

  async function sendToBackground(type, payload) {
    try {
      return await chrome.runtime.sendMessage({ type, payload });
    } catch {
      return null;
    }
  }

  function report(payload, step, message) {
    const key = `${step}|${message}`;
    const now = Date.now();
    if (lastProgress.key === key && now - lastProgress.at < 1200) return;
    lastProgress = { key, at: now };
    sendToBackground('GD_CLAIM_PROGRESS', { gameId: payload.gameId, step, message, at: now });
  }

  function defaultBlockers() {
    const custom = config?.blockers || {};
    return {
      captcha: {
        selectors: [
          'iframe[src*="recaptcha" i][src*="bframe" i]',
          'iframe[title*="recaptcha" i][title*="challenge" i]',
          'iframe[src*="hcaptcha.com" i]',
          'iframe[src*="challenges.cloudflare.com" i]',
          '.h-captcha',
          '.cf-turnstile',
          '.g-recaptcha',
          '#px-captcha',
          '[data-sitekey]',
          ...(custom.captcha?.selectors || []),
        ],
        text: [
          /verify (?:that )?you are (?:a )?human/i,
          /complete the captcha/i,
          /are you a robot/i,
          /select all (?:images|squares)/i,
          /checking your browser before accessing/i,
          /just a moment\.\.\./i,
          /performing security verification/i,
          /security verification/i,
          ...(custom.captcha?.text || []),
        ],
      },
      twoFactor: {
        url: [
          /two-?factor/i,
          /\/mfa(?:\/|\?|$)/i,
          /\/2fa(?:\/|\?|$)/i,
          /verify-?identity/i,
          ...(custom.twoFactor?.url || []),
        ],
        selectors: [
          'input[autocomplete="one-time-code"]',
          'input[name*="otp" i]',
          'input[name*="twofactor" i]',
          'input[name*="2fa" i]',
          'input[name*="verificationCode" i]',
          'input[name*="securityCode" i]',
          'input[id*="otp" i]',
          ...(custom.twoFactor?.selectors || []),
        ],
        text: [
          /two-?factor/i,
          /\b2fa\b/i,
          /verification code/i,
          /verify your identity/i,
          /enter the (?:security |verification )?code/i,
          /authenticator app/i,
          /multi-?factor/i,
          /confirm your identity/i,
          ...(custom.twoFactor?.text || []),
        ],
      },
      login: {
        url: [
          /\/login(?:\/|\?|$)/i,
          /\/sign-?in(?:\/|\?|$)/i,
          /login\.live\.com/i,
          /accounts\.epicgames\.com/i,
          /\/id\/login/i,
          ...(custom.login?.url || []),
        ],
        selectors: [
          'input[type="password"]',
          'form[action*="login" i] input[type="email"]',
          'form[action*="signin" i] input[type="email"]',
          ...(custom.login?.selectors || []),
        ],
        text: [
          /sign in to continue/i,
          /sign in to your/i,
          /log in to continue/i,
          /log in to your/i,
          /please sign in/i,
          /please log in/i,
          /enter your password/i,
          /welcome back[,!]?\s*sign in/i,
          ...(custom.login?.text || []),
        ],
        linkTexts: (custom.login?.linkTexts || []).map((value) => String(value).toLowerCase()),
      },
      ageGate: {
        url: [/\/agecheck\//i, ...(custom.ageGate?.url || [])],
        selectors: [
          '#agegate_box',
          '.agegate_birthday_selector',
          'select[name="ageDay"]',
          'select[name="ageMonth"]',
          'select[name="ageYear"]',
          'form[action*="agecheck" i]',
          ...(custom.ageGate?.selectors || []),
        ],
        text: [
          /enter your birth ?date/i,
          /please enter your birth/i,
          /confirm your age/i,
          /age verification/i,
          /you must be .{0,14} or older/i,
          ...(custom.ageGate?.text || []),
        ],
      },
    };
  }

  function hasVisibleExactLink(linkTexts) {
    if (!linkTexts || !linkTexts.length) return false;
    const wanted = new Set(linkTexts.map((t) => norm(t).toLowerCase()));
    for (const scope of searchRoots(document)) {
      for (const el of safeQueryAll(scope, 'button, a, [role="button"]')) {
        if (!isVisible(el)) continue;
        const label = textOf(el).toLowerCase();
        if (wanted.has(label)) return true;
      }
    }
    return false;
  }

  function checkBlockersSync() {
    if (!config) return null;
    const blockers = defaultBlockers();
    const href = String(window.location.href || '');
    const text = bodyText();

    if (visibleOne(blockers.captcha.selectors.join(', ')) || matchesAnyRegex(text, blockers.captcha.text)) {
      return {
        reason: 'captcha_required',
        message: 'Complete the security check in this tab, then choose Recheck & resume.',
      };
    }

    if (
      matchesAnyRegex(href, blockers.twoFactor.url) ||
      visibleOne(blockers.twoFactor.selectors.join(', ')) ||
      matchesAnyRegex(text, blockers.twoFactor.text)
    ) {
      return {
        reason: 'two_factor_required',
        message: 'Complete the two-factor verification in this tab, then choose Recheck & resume.',
      };
    }

    if (
      matchesAnyRegex(href, blockers.login.url) ||
      visibleOne(blockers.login.selectors.join(', ')) ||
      matchesAnyRegex(text, blockers.login.text) ||
      hasVisibleExactLink(blockers.login.linkTexts)
    ) {
      return {
        reason: 'login_required',
        message: 'Sign in to your account in this tab, then choose Recheck & resume.',
      };
    }

    if (
      matchesAnyRegex(href, blockers.ageGate.url) ||
      visibleOne(blockers.ageGate.selectors.join(', ')) ||
      matchesAnyRegex(text, blockers.ageGate.text)
    ) {
      return {
        reason: 'age_gate',
        message: 'Confirm your age in this tab, then choose Recheck & resume.',
      };
    }

    return null;
  }

  function parseMoneyText(raw) {
    if (!raw) return NaN;
    let t = String(raw).replace(/\u00a0/g, ' ').replace(/[^\d.,-]/g, '').trim();
    if (!t) return NaN;
    if (t.includes(',') && t.includes('.')) {
      if (t.lastIndexOf(',') > t.lastIndexOf('.')) t = t.replace(/\./g, '').replace(',', '.');
      else t = t.replace(/,/g, '');
    } else if (t.includes(',') && /^\-?\d+,\d{1,2}$/.test(t)) {
      t = t.replace(',', '.');
    } else {
      t = t.replace(/,/g, '');
    }
    const value = Number.parseFloat(t);
    return Number.isFinite(value) ? value : NaN;
  }

  function moneyValuesFromText(text) {
    const matches = String(text || '').match(/(?:US\$|USD\s*|฿|THB\s*|\$|€|£)\s*-?\d[\d,]*(?:[.,]\d{1,2})?|-?\d[\d,]*(?:[.,]\d{1,2})?\s*(?:USD|EUR|GBP|THB|฿)/gi) || [];
    return matches.map(parseMoneyText).filter((n) => Number.isFinite(n));
  }

  const GENERIC_TOTAL_SELECTORS = [
    '.order-summary-total',
    '.order-total',
    '.grand-total',
    '.cart-total',
    '.checkout-total',
    '.total-price-final',
    '[data-testid="order-total"]',
    '[data-testid="order-summary-total"]',
    '[data-testid="checkout-total"]',
    '[data-testid="cart-total"]',
    '[data-testid="purchase-total"]',
  ];

  function collectTotals(root = document) {
    const found = [];
    const seen = new Set();
    const add = (el) => {
      if (!el || seen.has(el) || !isVisible(el)) return;
      if (el.closest('del, s, [aria-hidden="true"]')) return;
      const values = moneyValuesFromText(textOf(el));
      if (!values.length) return;
      seen.add(el);
      // If a row contains several numbers, the final one is the payable total.
      found.push({ value: values[values.length - 1], text: textOf(el), el });
    };

    const selectors = [...(config?.totalSelectors || []), ...GENERIC_TOTAL_SELECTORS];
    for (const selector of selectors) {
      for (const el of safeQueryAll(root, selector)) add(el);
    }

    for (const row of safeQueryAll(root, 'tr, [role="row"], .total-line, [class*="total-line" i], [class*="total-row" i]')) {
      if (!isVisible(row)) continue;
      const label = textOf(row);
      if (/^(?:order\s+)?total\b/i.test(label) || /^(?:grand total|total due|amount due)\b/i.test(label)) {
        if (/^subtotal\b/i.test(label)) continue;
        if (/^total\s+savings\b/i.test(label)) continue;
        add(row);
      }
    }

    return found;
  }

  function throwBlock(reason, message) {
    throw new ClaimBlock(reason, message);
  }

  function makeContext(payload, run) {
    const ctx = {
      payload,
      config,
      run,
      sleep,
      log(step, message) {
        report(payload, step, message);
      },
      markSuccess() {
        if (run) run.successSeen = true;
      },
      isVisible,
      textOf,
      bodyText,
      checkBlockers() {
        return checkBlockersSync();
      },
      visibleOne,
      visibleAll(selector, root = document) {
        const found = [];
        const seen = new Set();
        for (const scope of searchRoots(root)) {
          for (const el of safeQueryAll(scope, selector)) {
            if (seen.has(el) || !isVisible(el)) continue;
            seen.add(el);
            found.push(el);
          }
        }
        return found;
      },
      matchesLabel(label, matcher) {
        if (!matcher) return Boolean(norm(label));
        if (matcher instanceof RegExp) matcher.lastIndex = 0;
        return toLabelMatcher(matcher)(label, null);
      },
      /**
       * Find the first visible, enabled element matching one of `selectors`,
       * without looking at its label. Use only for truly language-independent
       * hooks (stable data-testid / structural selectors). Searches the root
       * plus same-origin iframes.
       */
      findAny(selectors, { root = document, filter = null } = {}) {
        const list = Array.isArray(selectors) ? selectors : [selectors];
        const roots = searchRoots(root);
        const seen = new Set();
        for (const selector of list) {
          for (const scope of roots) {
            for (const el of safeQueryAll(scope, selector)) {
              if (seen.has(el) || !isVisible(el)) continue;
              seen.add(el);
              if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
              if (filter && !filter(el)) continue;
              return el;
            }
          }
        }
        return null;
      },
      /**
       * Find a visible, enabled action control by selector priority, then by
       * its label. `matcher` accepts a RegExp, a keyword array (bilingual
       * exact match, whitespace-insensitive) or a predicate. Same-origin
       * iframes are searched too; cross-origin frames run their own engine.
       */
      findAction(selectors, matcher, root = document) {
        const list = Array.isArray(selectors) ? selectors : [selectors];
        const matches = toLabelMatcher(matcher);
        const roots = searchRoots(root);
        const seen = new Set();
        for (const selector of list) {
          for (const scope of roots) {
            for (const el of safeQueryAll(scope, selector)) {
              if (seen.has(el) || !isVisible(el)) continue;
              seen.add(el);
              if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
              const label = textOf(el);
              if (!label) continue;
              if (!matches(label, el)) continue;
              return el;
            }
          }
        }
        return null;
      },
      async findByText(selectors, textRegex, root = document) {
        return ctx.findAction(selectors, textRegex, root);
      },
      async waitForAction(selectors, matcher, { root = document, timeout = 8000, interval = 200 } = {}) {
        return ctx.waitFor(() => ctx.findAction(selectors, matcher, root), { timeout, interval });
      },
      async waitFor(predicate, { timeout = 9000, interval = 250 } = {}) {
        const deadline = Date.now() + timeout;
        while (true) {
          const block = checkBlockersSync();
          if (block) throw new ClaimBlock(block.reason, block.message);
          let value = null;
          try {
            value = await predicate();
          } catch (error) {
            if (error instanceof ClaimBlock) throw error;
            value = null;
          }
          if (value) return value;
          if (Date.now() >= deadline) return null;
          await sleep(Math.min(interval, Math.max(0, deadline - Date.now())));
        }
      },
      verifyFreeListing({ root = null } = {}) {
        const globalText = bodyText();
        const strong =
          /(?:-\s*100\s*%|100\s*%\s*off|free to keep|free weekend|(?:US\$|USD\s*|\$|€|£|฿)\s?0[.,]00)/i;
        if (strong.test(globalText)) return { ok: true };
        if (root) {
          const el = typeof root === 'string' ? document.querySelector(root) : root;
          const scoped = el ? textOf(el) : '';
          if (/\bfree\b/i.test(scoped) || /ฟรี|ลด\s*100\s*%|ลดราคา\s*100\s*%/.test(scoped) || strong.test(scoped)) {
            return { ok: true };
          }
        }
        return {
          ok: false,
          message: "This page doesn't confirm a free (100% off) offer — GiftDrop stopped before clicking.",
        };
      },
      collectTotals,
      assertZeroTotal({ require = true, root = document } = {}) {
        const totals = collectTotals(root);
        const positive = totals.find((t) => t.value > 0.005);
        if (positive) {
          throw new ClaimBlock(
            'paid_total',
            `A non-zero total (${norm(positive.text).slice(0, 60)}) was detected. GiftDrop never places a paid order.`,
          );
        }
        if (!totals.length && require) {
          throw new ClaimBlock(
            'paid_total',
            "GiftDrop couldn't verify a $0.00 total, so it stopped before confirming the order.",
          );
        }
        return totals.length ? totals[totals.length - 1].value : null;
      },
      block(reason, message) {
        throwBlock(reason, message);
      },
    };
    return ctx;
  }

  function stopFallback() {
    if (fallbackWatch) {
      if (fallbackWatch.timer) clearTimeout(fallbackWatch.timer);
      fallbackWatch = null;
    }
  }

  const REENGAGE_REASONS = new Set([
    'login_required',
    'two_factor_required',
    'captcha_required',
    'age_gate',
  ]);

  function startFallbackWatch(payload, initialReason) {
    stopFallback();
    const watch = {
      gameId: payload.gameId,
      initialReason,
      // Only "blocker cleared" reasons are auto-resumed. Wildcard reasons
      // such as DOM mismatch or paid_total must never loop automatically —
      // the watcher still detects a manual success in this tab.
      canReengage: REENGAGE_REASONS.has(initialReason),
      startedAt: Date.now(),
      clearedStreak: 0,
      clearedSent: false,
      timer: null,
      busy: false,
    };
    fallbackWatch = watch;

    const tick = async () => {
      if (fallbackWatch !== watch) return;
      if (Date.now() - watch.startedAt > FALLBACK_WATCH_MS) {
        stopFallback();
        return;
      }
      if (!watch.busy) {
        watch.busy = true;
        try {
          const block = checkBlockersSync();
          if (!block) {
            let success = false;
            try {
              const run = { gameId: payload.gameId, running: false, successSeen: false };
              success = Boolean(await config.isSuccess(makeContext(payload, run)));
            } catch {
              success = false;
            }
            if (success) {
              stopFallback();
              await sendToBackground('GD_CLAIM_RESULT', {
                gameId: payload.gameId,
                outcome: 'success',
                resumed: true,
                message: 'The claim was completed in the storefront tab.',
              });
              return;
            }
            if (watch.canReengage && !watch.clearedSent) {
              watch.clearedStreak += 1;
              if (watch.clearedStreak >= 2) {
                watch.clearedSent = true;
                await sendToBackground('GD_FALLBACK_CLEARED', { gameId: payload.gameId });
              }
            }
          } else {
            watch.clearedStreak = 0;
          }
        } catch {
          // Ignore transient DOM errors while watching; the next tick retries.
        }
        watch.busy = false;
      }
      if (fallbackWatch === watch) {
        watch.timer = setTimeout(tick, 1500);
      }
    };

    watch.timer = setTimeout(tick, 1500);
  }

  async function attemptClaim(payload, run) {
    const ctx = makeContext(payload, run);
    try {
      await sleep(280);
      const initialBlock = checkBlockersSync();
      if (initialBlock) throw new ClaimBlock(initialBlock.reason, initialBlock.message);

      if (await config.isSuccess(ctx)) {
        ctx.markSuccess();
        return { outcome: 'success' };
      }

      await config.flow(ctx);

      if (run.successSeen || (await config.isSuccess(ctx))) {
        return { outcome: 'success' };
      }
      return {
        outcome: 'action_required',
        reason: 'dom_mismatch',
        message: config.messages?.domMismatch || DEFAULT_DOM_MISMATCH,
      };
    } catch (error) {
      if (error && error.claimBlock) {
        return { outcome: 'action_required', reason: error.reason, message: error.message };
      }
      return {
        outcome: 'action_required',
        reason: 'dom_mismatch',
        message: config.messages?.domMismatch || DEFAULT_DOM_MISMATCH,
      };
    }
  }

  async function startRun(payload) {
    if (!config || !payload || !payload.gameId) return;
    if (activeRun && activeRun.running) {
      // Same tab can only run one claim flow at a time.
      if (activeRun.gameId !== payload.gameId) return;
      return;
    }
    stopFallback();
    const run = {
      gameId: payload.gameId,
      platform: config.platform || payload.platform,
      running: true,
      successSeen: false,
    };
    activeRun = run;
    lastProgress = { key: '', at: 0 };
    report(payload, 'starting', 'Checking the free offer on this page…');

    const result = await attemptClaim(payload, run);
    run.running = false;

    if (result.outcome === 'success') {
      report(payload, 'success', 'Claim confirmed. Updating your library…');
      await sendToBackground('GD_CLAIM_RESULT', {
        gameId: payload.gameId,
        outcome: 'success',
        message: 'Claim confirmed.',
      });
      return;
    }

    const reason = result.reason || 'dom_mismatch';
    const message = result.message || DEFAULT_DOM_MISMATCH;

    // Sub-frames (Epic's embedded checkout, Microsoft Store's buy box) rarely
    // contain the whole flow. A sub-frame that simply found no controls must
    // not fail the claim — only the top frame reports "controls not found"
    // after its retry window. Real blockers and paid-total stops still report.
    if (!IS_TOP_FRAME && reason === 'dom_mismatch') return;

    report(payload, 'action_required', message);
    await sendToBackground('GD_CLAIM_RESULT', {
      gameId: payload.gameId,
      outcome: 'action_required',
      reason,
      message,
    });
    startFallbackWatch(payload, reason);
  }

  function start(configInput) {
    config = configInput || {};
    if (!Array.isArray(config.totalSelectors)) config.totalSelectors = [];
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') return false;
    if (message.type === 'GD_CLAIM_START') {
      startRun(message.payload)
        .then(() => sendResponse({ ok: true }))
        .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
      return true;
    }
    if (message.type === 'GD_CLAIM_PING') {
      sendResponse({
        ok: true,
        engine: 'giftdrop',
        platform: config?.platform || null,
        active: activeRun && activeRun.running ? activeRun.gameId : null,
        watching: fallbackWatch ? fallbackWatch.gameId : null,
      });
      return false;
    }
    return false;
  });

  globalThis.__giftdropClaimEngine = {
    installed: true,
    start,
    // Exported for in-page diagnostics / tests only.
    diagnostics() {
      return {
        platform: config?.platform || null,
        active: activeRun ? { ...activeRun } : null,
        watching: fallbackWatch ? fallbackWatch.gameId : null,
      };
    },
  };
})();