/**
 * GiftDrop — GOG claim flow.
 *
 * Handles GOG's giveaway "Add to library / Claim" CTA and, for 100%-off catalog
 * offers, the cart / checkout path. Every checkout or order-confirmation click
 * requires a verified $0.00 total. Login, 2FA, CAPTCHA and age gates are
 * detected by the shared engine.
 *
 * v1.0.1: bilingual English + Thai keywords ("รับเลย", "Claim",
 * "Yes, and claim the game", cart/checkout labels) and SPA-aware handling of
 * the redirect from the main GOG page to a /giveaway page — when the URL
 * changes, the flow keeps watching the new page for the claim controls.
 */
(() => {
  'use strict';
  const engine = globalThis.__giftdropClaimEngine;
  if (!engine) return;

  const SUCCESS_TEXT =
    /(?:game|item|product|order).{0,60}(?:added to your (?:gog )?(?:library|account|collection)|in your (?:gog )?library)|already (?:in your (?:gog )?library|owned|purchased)|you (?:already )?own this|thank you for your (?:order|purchase)|your order (?:is )?(?:complete|confirmed)|purchase (?:is )?complete|order (?:is )?complete|successfully (?:claimed|purchased|added)|has been added to your library|is now in your library|คุณเป็นเจ้าของ(?:เกม|ผลิตภัณฑ์|รายการ)?นี้(?:อยู่)?แล้ว|อยู่ใน(?:ไลบรารี|คลัง|คอลเลกชัน)(?:gog)?(?:ของคุณ)?แล้ว|เพิ่ม(?:เกม|รายการ)?ลงใน(?:ไลบรารี|คลัง)(?:ของคุณ)?แล้ว|เพิ่ม(?:แล้ว)?ใน(?:ไลบรารี|คลัง)(?:ของคุณ)?แล้ว|คำสั่งซื้อ(?:เสร็จสมบูรณ์|สำเร็จ)|ขอบคุณสำหรับ(?:คำสั่งซื้อ|การซื้อ)|อ้างสิทธิ์(?:สำเร็จ|เรียบร้อยแล้ว)|รับเกมสำเร็จ|ซื้อสำเร็จ/i;

  const DIRECT_KEYWORDS = [
    'add to library',
    'claim',
    'claim game',
    'claim now',
    'get it free',
    'get free',
    'get for free',
    'add to my library',
    'add free',
    'get game',
    'yes, and claim the game',
    'รับเลย',
    'รับ',
    'รับเกม',
    'รับฟรี',
    'รับเกมฟรี',
    'เพิ่มลงในคลัง',
    'เพิ่มในคลัง',
    'เพิ่มลงในไลบรารี',
    'เพิ่มในไลบรารี',
    'อ้างสิทธิ์',
    'อ้างสิทธิ์เกม',
  ];
  const CART_ENTRY_KEYWORDS = [
    'add to cart',
    'buy now',
    'buy',
    'purchase',
    'เพิ่มในรถเข็น',
    'เพิ่มลงในรถเข็น',
    'ซื้อเลย',
    'ซื้อ',
    'ซื้อตอนนี้',
  ];
  const CHECKOUT_KEYWORDS = [
    ...CART_ENTRY_KEYWORDS,
    'checkout',
    'check out',
    'proceed to checkout',
    'continue to checkout',
    'place order',
    'place your order',
    'confirm order',
    'complete order',
    'pay now',
    'pay',
    'confirm and pay',
    'confirm',
    'complete purchase',
    'ชำระเงิน',
    'ชำระเงินตอนนี้',
    'ดำเนินการชำระเงิน',
    'ไปที่ชำระเงิน',
    'ดำเนินการสั่งซื้อ',
    'ทำการสั่งซื้อ',
    'สั่งซื้อ',
    'ยืนยันการสั่งซื้อ',
    'ยืนยันคำสั่งซื้อ',
    'ยืนยัน',
    'ยืนยันและชำระเงิน',
    'รับเลย',
  ];
  const OWNED_KEYWORDS = [
    'play',
    'install',
    'in library',
    'in your library',
    'owned',
    'already owned',
    'เล่น',
    'เล่นเลย',
    'ติดตั้ง',
    'อยู่ในไลบรารี',
    'อยู่ในคลัง',
    'เป็นเจ้าของแล้ว',
    'เป็นเจ้าของ',
  ];

  const DIRECT_SELECTORS = [
    '[data-testid*="add-to-library" i]',
    '[data-testid*="claim" i]',
    '[class*="add-to-library" i]',
    '[class*="claim" i] button',
    '[class*="giveaway" i] button',
    '[class*="giveaway" i] a',
    'button',
    'a',
    '[role="button"]',
  ];
  const CHECKOUT_SELECTORS = [
    '[data-testid*="checkout" i]',
    '[data-testid*="buy" i]',
    '[class*="checkout" i] button',
    '[class*="buy" i] button',
    '[class*="cart" i] button',
    '[class*="summary" i] button',
    'button',
    'a',
    '[role="button"]',
  ];
  const SCOPE_SELECTOR =
    '[role="dialog"], [aria-modal="true"], [class*="cart" i], [class*="checkout" i], [class*="orderSummary" i], [class*="order-summary" i], [class*="summary" i], [class*="purchase" i], [class*="modal" i], [data-testid*="cart" i], [data-testid*="checkout" i], [data-testid*="order" i]';

  engine.start({
    platform: 'gog',
    totalSelectors: [
      '.cart-summary-total',
      '.cart-total',
      '.summary-total',
      '.order-total',
      '.grand-total',
      '.final-price',
      '.total-price',
      '[data-testid*="total" i]',
      '[data-testid*="cart-total" i]',
      '[class*="totalPrice" i]',
      '[class*="total-price" i]',
      '[class*="summaryTotal" i]',
      '[class*="orderTotal" i]',
      '[class*="cartTotal" i]',
    ],
    blockers: {
      login: {
        selectors: ['input[name="username"]', 'input[name="password"]', 'form[action*="login" i]'],
        linkTexts: ['sign in', 'log in', 'เข้าสู่ระบบ'],
      },
      twoFactor: {
        selectors: ['input[name*="twofactor" i]', 'input[name*="2fa" i]', 'input[autocomplete="one-time-code"]'],
      },
      ageGate: {
        url: [/agegate/i, /age-gate/i, /\/age(?:\/|\?|$)/i],
        selectors: ['[class*="age-gate" i]', '[class*="ageGate" i]', '[data-testid*="age-gate" i]', '#ageGate'],
      },
    },
    async isSuccess(ctx) {
      const text = ctx.bodyText();
      if (SUCCESS_TEXT.test(text)) return true;
      const owned = ctx.findAction(
        [
          '[class*="library" i] button',
          '[class*="library" i] a',
          '[class*="owned" i] button',
          '[class*="owned" i] a',
          '[data-testid*="owned" i]',
          'button',
          'a',
        ],
        OWNED_KEYWORDS,
      );
      return Boolean(owned);
    },
    async flow(ctx) {
      let deadline = Date.now() + 30000;
      let lastHref = String(window.location.href);
      let directClicks = 0;
      let checkoutClicks = 0;

      while (Date.now() < deadline) {
        // GOG can move from the main storefront to a /giveaway page (sometimes
        // as a client-side route change). Watch the URL and keep the flow
        // alive on the new page instead of timing out on the old one.
        const href = String(window.location.href);
        if (href !== lastHref) {
          lastHref = href;
          deadline = Date.now() + 30000;
          ctx.log('resuming', 'The GOG page changed to the giveaway — looking for the Claim button…');
          await ctx.sleep(250);
          continue;
        }

        if (await ctx.config.isSuccess(ctx)) {
          ctx.markSuccess();
          return;
        }

        const blocker = ctx.checkBlockers();
        if (blocker) ctx.block(blocker.reason, blocker.message);

        // 1) A direct free "Add to library / Claim" button needs no cart step.
        if (directClicks < 2) {
          const directButton = ctx.findAction(DIRECT_SELECTORS, DIRECT_KEYWORDS);
          if (directButton) {
            const scope =
              directButton.closest('[class*="giveaway" i], [class*="product" i], [class*="buy" i], [class*="purchase" i], main') ||
              directButton.parentElement;
            const freeCheck = ctx.verifyFreeListing({ root: scope });
            if (!freeCheck.ok) ctx.block('paid_total', freeCheck.message);
            const late = ctx.checkBlockers();
            if (late) ctx.block(late.reason, late.message);
            ctx.log('claiming', 'Adding the free GOG game to your library…');
            directButton.click();
            directClicks += 1;
            await ctx.sleep(1400);
            continue;
          }
        }

        // 2) Cart / checkout path. Every step needs a visible $0.00 total or a
        //    clearly free (100%-off) listing; nothing is confirmed without it.
        if (checkoutClicks < 4) {
          const checkoutButton = ctx.findAction(CHECKOUT_SELECTORS, CHECKOUT_KEYWORDS);
          if (checkoutButton) {
            const label = ctx.textOf(checkoutButton);
            const scope = checkoutButton.closest(SCOPE_SELECTOR) || document;
            const isCartEntryLabel = ctx.matchesLabel(label, CART_ENTRY_KEYWORDS);

            if (isCartEntryLabel) {
              // Product-page "Buy now" can be the first step. Only accept it
              // when the product itself is explicitly free / 100% off.
              const productScope =
                checkoutButton.closest('[class*="product" i], [class*="buy" i], [class*="purchase" i], main') ||
                checkoutButton.parentElement;
              const freeCheck = ctx.verifyFreeListing({ root: productScope });
              if (!freeCheck.ok) ctx.block('paid_total', freeCheck.message);
            }

            // Even for an entry button, if a total is already visible and it is
            // positive, stop immediately.
            const visibleTotals = ctx.collectTotals(scope);
            if (visibleTotals.some((t) => t.value > 0.005)) {
              ctx.block('paid_total', 'A non-zero total was detected in the cart. GiftDrop never places a paid order.');
            }

            if (!isCartEntryLabel) {
              // Checkout / place order / pay / confirm: require a verified $0.00 total.
              ctx.assertZeroTotal({ require: true, root: scope });
            }

            const late = ctx.checkBlockers();
            if (late) ctx.block(late.reason, late.message);
            ctx.log(
              'ordering',
              isCartEntryLabel
                ? 'Opening the $0.00 GOG cart…'
                : 'Total verified at $0.00 — continuing the GOG checkout…',
            );
            checkoutButton.click();
            checkoutClicks += 1;
            await ctx.sleep(1500);
            continue;
          }
        }

        await ctx.sleep(320);
      }

      if (await ctx.config.isSuccess(ctx)) {
        ctx.markSuccess();
        return;
      }
      const finalBlocker = ctx.checkBlockers();
      if (finalBlocker) ctx.block(finalBlocker.reason, finalBlocker.message);
      ctx.block(
        'dom_mismatch',
        "We couldn't find GOG's Claim / Add to library or checkout controls, or couldn't verify a $0.00 total. The layout may have changed, or the offer may have ended.",
      );
    },
  });
})();