/**
 * GiftDrop — Epic Games Store claim flow.
 * Handles the free "Get" CTA and Epic's Place Order review step, with a strict
 * $0.00 total guard before the order is confirmed. Login / 2FA / CAPTCHA /
 * age gates are detected by the shared engine.
 *
 * v1.0.1:
 *  - Language-independent controls (stable data-testid / aria-label / the
 *    primary CTA inside the purchase area) are tried BEFORE any text match.
 *  - Bilingual English + Thai keyword fallback for the store CTA and the
 *    checkout / Place Order confirmation.
 *  - Runs in every frame; the shared engine searches same-origin iframes and
 *    each cross-origin frame (Epic's embedded checkout) runs its own copy.
 *  - The retry loop keeps watching for up to 30 s (well above the 5–10 s
 *    minimum) before reporting a missing control.
 */
(() => {
  'use strict';
  const engine = globalThis.__giftdropClaimEngine;
  if (!engine) return;

  const SUCCESS_TEXT =
    /thanks for your order|order (?:is )?confirmed|order (?:is )?complete|purchase complete|added to your (?:epic games )?library|already in (?:your|the) library|is now in your library|you own this product|successfully claimed|claimed successfully|ขอบคุณสำหรับคำสั่งซื้อ|คำสั่งซื้อ(?:ของคุณ)?(?:เสร็จสมบูรณ์|สำเร็จ|เสร็จสิ้น)|สั่งซื้อสำเร็จ|อยู่ใน(?:คลัง|ไลบรารี|คลังเกม)(?:ของคุณ)?แล้ว|เพิ่ม(?:เกม)?ลงใน(?:คลัง|ไลบรารี)(?:ของคุณ)?แล้ว|คุณเป็นเจ้าของ(?:ผลิตภัณฑ์|เกม)?นี้(?:อยู่)?แล้ว|เป็นเจ้าของแล้ว|รับเกมสำเร็จ|อ้างสิทธิ์สำเร็จ/i;

  // Bilingual fallback keywords (exact label match; whitespace-insensitive).
  const GET_KEYWORDS = [
    'get',
    'claim',
    'รับ',
    'รับเกม',
    'ดาวน์โหลดฟรี',
    'free',
    'get now',
    'claim now',
    'get it free',
    'add to library',
    'รับฟรี',
    'รับเลย',
    'เพิ่มลงในคลัง',
  ];
  const FINAL_KEYWORDS = [
    'place order',
    'confirm',
    'ทำการสั่งซื้อ',
    'สั่งซื้อ',
    'ยืนยัน',
    'รับเลย',
    'confirm order',
    'complete order',
    'place your order',
    'complete purchase',
    'ยืนยันการสั่งซื้อ',
    'ยืนยันคำสั่งซื้อ',
    'ดำเนินการสั่งซื้อ',
  ];
  const OWNED_KEYWORDS = [
    'in library',
    'in your library',
    'owned',
    'already owned',
    'already in your library',
    'อยู่ในคลัง',
    'อยู่ในไลบรารี',
    'เป็นเจ้าของแล้ว',
    'ติดตั้ง',
    'เล่น',
  ];

  const ACTION_SELECTORS = ['button', '[role="button"]', 'a', 'input[type="button"]', 'input[type="submit"]'];
  const CONTROL_SELECTOR = 'button, a, [role="button"], input[type="button"], input[type="submit"]';

  // Language-independent hooks, highest priority first.
  const FINAL_FIRST_SELECTORS = [
    '[data-testid*="place-order" i]',
    '[data-testid*="placeOrder" i]',
    '[data-testid*="confirm-order" i]',
    '[data-testid*="confirmOrder" i]',
    '[data-testid*="order-confirm" i]',
    '[data-testid*="checkout-confirm" i]',
    'button[aria-label*="place order" i]',
    'button[aria-label*="confirm order" i]',
    'button[aria-label*="complete order" i]',
  ];
  const GET_FIRST_SELECTORS = [
    '[data-testid="purchase-cta-button"]',
    '[data-testid*="get-button" i]',
    '[data-testid*="claim-button" i]',
    '[data-testid*="purchase-cta" i]',
    'button[aria-label="Get" i]',
  ];

  const CHECKOUT_SCOPE =
    '[role="dialog"], [aria-modal="true"], [data-testid*="purchase" i], [data-testid*="checkout" i], [class*="purchase" i], [class*="checkout" i], [class*="modal" i]';

  function resolveControl(el) {
    if (!el) return null;
    if (el.matches(CONTROL_SELECTOR)) return el;
    return el.closest(CONTROL_SELECTOR) || null;
  }

  function findFirstControl(ctx, selectors, { root, filter } = {}) {
    let picked = null;
    ctx.findAny(selectors, {
      root,
      filter: (el) => {
        const control = resolveControl(el);
        if (!control) return false;
        if (control.disabled || control.getAttribute('aria-disabled') === 'true') return false;
        if (filter && !filter(control)) return false;
        picked = control;
        return true;
      },
    });
    return picked;
  }

  function findFinalControl(ctx) {
    // Stable order/checkout hooks win regardless of the storefront language.
    return findFirstControl(ctx, FINAL_FIRST_SELECTORS) || ctx.findAction(ACTION_SELECTORS, FINAL_KEYWORDS);
  }

  function findGetControl(ctx) {
    const byHook = findFirstControl(ctx, GET_FIRST_SELECTORS, {
      filter: (control) => {
        const label = ctx.textOf(control);
        // Never mistake a checkout confirmation or an owned/library state for
        // the store-page Get CTA, even if a test id is shared across views.
        if (ctx.matchesLabel(label, FINAL_KEYWORDS) || ctx.matchesLabel(label, OWNED_KEYWORDS)) return false;
        if (control.closest('[role="dialog"], [aria-modal="true"], [data-testid*="checkout" i]')) return false;
        return true;
      },
    });
    if (byHook) return byHook;
    return ctx.findAction(ACTION_SELECTORS, GET_KEYWORDS);
  }

  engine.start({
    platform: 'epic',
    totalSelectors: [
      '[data-testid="order-summary-total"]',
      '[data-testid="purchase-total"]',
      '[data-testid="checkout-total"]',
      '[data-testid*="order-total" i]',
      '[data-testid*="total-price" i]',
      '[class*="orderTotal" i]',
      '[class*="order-total" i]',
    ],
    blockers: {
      login: {
        linkTexts: ['sign in', 'log in'],
      },
    },
    async isSuccess(ctx) {
      const text = ctx.bodyText();
      if (SUCCESS_TEXT.test(text)) return true;
      const ownedCta = ctx.findAction(
        ['[data-testid="purchase-cta-button"]', 'button', 'a', '[role="button"]'],
        OWNED_KEYWORDS,
      );
      return Boolean(ownedCta);
    },
    async flow(ctx) {
      const deadline = Date.now() + 30000;
      let clickedGet = false;
      let finalClicks = 0;

      // Retry / watch loop: the storefront may stream the CTA, the checkout
      // dialog or a cross-origin checkout iframe in well after DOMContentLoaded.
      // We keep polling for 30 s before reporting a missing control.
      while (Date.now() < deadline) {
        if (await ctx.config.isSuccess(ctx)) {
          ctx.markSuccess();
          return;
        }

        const blocker = ctx.checkBlockers();
        if (blocker) ctx.block(blocker.reason, blocker.message);

        const finalButton = findFinalControl(ctx);
        if (finalButton) {
          const scope = finalButton.closest(CHECKOUT_SCOPE) || document;
          // Accept an EULA checkbox inside the checkout dialog if present.
          const checkbox = ctx.visibleOne('input[type="checkbox"]:not(:checked)', scope);
          if (checkbox) {
            checkbox.click();
            await ctx.sleep(350);
            continue;
          }

          if (finalClicks >= 2) {
            await ctx.sleep(400);
            continue;
          }

          ctx.assertZeroTotal({ require: true, root: scope });
          const lateBlocker = ctx.checkBlockers();
          if (lateBlocker) ctx.block(lateBlocker.reason, lateBlocker.message);

          ctx.log('ordering', 'Total verified at $0.00 — placing the order…');
          finalButton.click();
          finalClicks += 1;

          const confirmed = await ctx.waitFor(
            async () => (await ctx.config.isSuccess(ctx)) || findFinalControl(ctx),
            { timeout: 15000, interval: 350 },
          );
          if (await ctx.config.isSuccess(ctx)) {
            ctx.markSuccess();
            return;
          }
          if (confirmed) {
            // Still on a final button (e.g. a second confirmation view). Loop to re-verify $0.00.
            continue;
          }
        }

        if (!clickedGet) {
          const getButton = findGetControl(ctx);
          if (getButton) {
            const purchaseRoot =
              getButton.parentElement?.closest('[data-testid*="purchase" i], [class*="purchase" i], [class*="buy" i]') ||
              getButton.parentElement ||
              getButton;
            const freeCheck = ctx.verifyFreeListing({ root: purchaseRoot });
            if (!freeCheck.ok) {
              ctx.block('paid_total', freeCheck.message);
            }
            const beforeClickBlocker = ctx.checkBlockers();
            if (beforeClickBlocker) ctx.block(beforeClickBlocker.reason, beforeClickBlocker.message);

            ctx.log('claiming', 'Opening the free Epic offer…');
            getButton.click();
            clickedGet = true;
            await ctx.sleep(1100);
            continue;
          }
        }

        await ctx.sleep(300);
      }

      if (await ctx.config.isSuccess(ctx)) {
        ctx.markSuccess();
        return;
      }
      const finalBlocker = ctx.checkBlockers();
      if (finalBlocker) ctx.block(finalBlocker.reason, finalBlocker.message);
      ctx.block(
        'dom_mismatch',
        "We couldn't find Epic's Get or Place Order controls. The layout may have changed, or the offer may have ended.",
      );
    },
  });
})();