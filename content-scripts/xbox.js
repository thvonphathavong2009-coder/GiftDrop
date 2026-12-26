/**
 * GiftDrop — Xbox / Microsoft Store claim flow.
 *
 * Microsoft's storefront uses several layouts (xbox.com, microsoft.com and
 * apps.microsoft.com). The flow is deliberately conservative: it only clicks a
 * clearly free "Get" CTA, or a checkout button after a visible $0.00 / 100%-off
 * listing AND a verified $0.00 order total. Any unexpected layout halts.
 *
 * v1.0.1: bilingual English + Thai keywords ("รับ", "เป็นเจ้าของแล้ว", "Get",
 * "Owned", checkout/confirm labels) and iframe support — the engine is injected
 * into all frames and also searches same-origin Microsoft Store buy-box frames.
 */
(() => {
  'use strict';
  const engine = globalThis.__giftdropClaimEngine;
  if (!engine) return;

  const SUCCESS_TEXT =
    /you own this (?:game|product|item)|this product is (?:now )?owned|added to your (?:account|library|collection)|is now in your (?:library|collection)|order (?:is )?complete|thanks for your order|purchase complete|successfully (?:purchased|claimed|acquired)|already (?:owned|purchased)|you already own|redeemed successfully|install(?:ing)? on your device|คุณเป็นเจ้าของ(?:เกม|ผลิตภัณฑ์|รายการ)?นี้(?:อยู่)?แล้ว|ผลิตภัณฑ์นี้เป็นเจ้าของแล้ว|เพิ่ม(?:แล้ว)?ใน(?:บัญชี|คลัง|คอลเลกชัน|ไลบรารี)(?:ของคุณ)?แล้ว|อยู่ใน(?:คลัง|ไลบรารี|คอลเลกชัน)(?:ของคุณ)?แล้ว|คำสั่งซื้อ(?:เสร็จสมบูรณ์|สำเร็จ)|ขอบคุณสำหรับคำสั่งซื้อ|ซื้อสำเร็จ|อ้างสิทธิ์สำเร็จ|แลกสำเร็จ|ดาวน์โหลดและติดตั้ง|กำลังติดตั้งบนอุปกรณ์ของคุณ/i;

  const GET_KEYWORDS = [
    'get',
    'get now',
    'get it free',
    'claim',
    'claim now',
    'add to library',
    'get for free',
    'download and claim',
    'รับ',
    'รับเลย',
    'รับเกม',
    'รับฟรี',
    'ดาวน์โหลดฟรี',
    'เพิ่มลงในคลัง',
    'เพิ่มในคลัง',
  ];
  const PURCHASE_KEYWORDS = [
    'buy',
    'buy now',
    'purchase',
    'purchase now',
    'add to cart',
    'buy for $0',
    'buy for $0.00',
    'get it',
    'checkout',
    'check out',
    'ซื้อ',
    'ซื้อเลย',
    'ซื้อตอนนี้',
    'เพิ่มในรถเข็น',
    'ชำระเงิน',
    'ดำเนินการชำระเงิน',
  ];
  // Labels that always mean "confirm the order" (need a verified $0.00 total).
  const ORDER_CONFIRM_KEYWORDS = [
    'place order',
    'place your order',
    'confirm order',
    'confirm purchase',
    'complete purchase',
    'complete order',
    'pay now',
    'pay',
    'confirm',
    'ทำการสั่งซื้อ',
    'สั่งซื้อ',
    'ยืนยันการสั่งซื้อ',
    'ยืนยันคำสั่งซื้อ',
    'ยืนยัน',
    'ชำระเงินตอนนี้',
    'ชำระเงิน',
    'รับเลย',
  ];
  // Navigation / first purchase steps — only treated as the final order step
  // when they sit inside a checkout / order dialog.
  const CHECKOUT_NAV_KEYWORDS = [
    'buy',
    'buy now',
    'purchase',
    'purchase now',
    'checkout',
    'check out',
    'proceed to checkout',
    'ซื้อ',
    'ซื้อเลย',
    'ซื้อตอนนี้',
    'ไปที่ชำระเงิน',
    'ดำเนินการชำระเงิน',
  ];
  const FINAL_CANDIDATE_KEYWORDS = [...ORDER_CONFIRM_KEYWORDS, ...CHECKOUT_NAV_KEYWORDS];
  const OWNED_KEYWORDS = [
    'play',
    'play now',
    'install',
    'install now',
    'owned',
    'in library',
    'you own this',
    'เล่น',
    'เล่นเลย',
    'ติดตั้ง',
    'ติดตั้งเลย',
    'เป็นเจ้าของแล้ว',
    'อยู่ในไลบรารี',
    'ในไลบรารี',
  ];

  const SCOPE_SELECTOR =
    '[role="dialog"], [aria-modal="true"], [data-bi-name*="checkout" i], [data-bi-name*="order" i], [data-automation-id*="checkout" i], [data-automation-id*="order" i], [data-testid*="checkout" i], [data-testid*="order" i], [class*="checkout" i], [class*="orderSummary" i], [class*="order-summary" i], [class*="purchase" i], [class*="pdp" i]';
  const ACTION_SELECTORS = ['button', '[role="button"]', 'a', 'input[type="submit"]', 'input[type="button"]'];

  engine.start({
    platform: 'xbox',
    totalSelectors: [
      '[data-automation-id*="order-total" i]',
      '[data-automation-id*="ordertotal" i]',
      '[data-bi-name*="order-total" i]',
      '[data-bi-name*="total" i]',
      '[data-testid*="order-total" i]',
      '[data-testid*="total" i]',
      '[class*="orderTotal" i]',
      '[class*="order-total" i]',
      '[class*="TotalPrice" i]',
      '[class*="total-price" i]',
      '#orderTotal',
      '#order-total',
    ],
    blockers: {
      login: {
        selectors: [
          'input[type="email"][name="loginfmt"]',
          'input[name="passwd"]',
          '#i0116',
          '#i0118',
          '[data-testid="signInButton"]',
        ],
        linkTexts: ['sign in', 'sign in to xbox', 'sign in to microsoft', 'เข้าสู่ระบบ'],
      },
      twoFactor: {
        selectors: [
          '#idDiv_SAOTCC_Description',
          '#idTxtBx_SAOTCC_OTC',
          '#idDiv_SAOTCS_Proofs',
          'input[name="otc"]',
          '[data-testid="mfaCode"]',
        ],
      },
    },
    async isSuccess(ctx) {
      const text = ctx.bodyText();
      if (SUCCESS_TEXT.test(text)) return true;
      // A library/install CTA only counts when it lives inside the buy box,
      // never a generic "Install" link in navigation.
      const owned = ctx.findAction(
        [
          '[data-bi-name*="buy" i] button',
          '[data-bi-name*="buy" i] a',
          '[data-automation-id*="buy" i] button',
          '[data-automation-id*="buy" i] a',
          '[data-testid*="buy" i] button',
          '[data-testid*="buy" i] a',
          '[class*="Purchase" i] button',
          '[class*="Purchase" i] a',
          '[class*="BuyBox" i] button',
          '[class*="BuyBox" i] a',
        ],
        OWNED_KEYWORDS,
      );
      return Boolean(owned);
    },
    async flow(ctx) {
      const deadline = Date.now() + 30000;
      let getClicks = 0;
      let purchaseClicks = 0;
      let finalClicks = 0;

      while (Date.now() < deadline) {
        if (await ctx.config.isSuccess(ctx)) {
          ctx.markSuccess();
          return;
        }

        const blocker = ctx.checkBlockers();
        if (blocker) ctx.block(blocker.reason, blocker.message);

        // 1) A genuine order confirmation step always requires a visible $0.00 total.
        const finalButton = ctx.findAction(
          [
            '[role="dialog"] button',
            '[role="dialog"] [role="button"]',
            'button',
            '[role="button"]',
            'input[type="submit"]',
            'a',
          ],
          FINAL_CANDIDATE_KEYWORDS,
        );
        if (finalButton && finalClicks < 2) {
          const scope = finalButton.closest(SCOPE_SELECTOR) || document;
          // A plain "Buy now" CTA on the product page is a first purchase step,
          // not the final order step. It still needs a free listing check; the
          // final order button always needs a verified $0.00 total.
          const label = ctx.textOf(finalButton);
          const isFinalOrderStep =
            ctx.matchesLabel(label, ORDER_CONFIRM_KEYWORDS) ||
            Boolean(
              finalButton.closest(
                '[role="dialog"], [aria-modal="true"], [class*="checkout" i], [class*="orderSummary" i], [class*="order-summary" i], [data-bi-name*="checkout" i], [data-automation-id*="checkout" i], [data-testid*="checkout" i]',
              ),
            );

          if (isFinalOrderStep) {
            const checkbox = ctx.visibleOne('input[type="checkbox"]:not(:checked)', scope);
            if (checkbox) {
              checkbox.click();
              await ctx.sleep(300);
              continue;
            }
            ctx.assertZeroTotal({ require: true, root: scope });
            const late = ctx.checkBlockers();
            if (late) ctx.block(late.reason, late.message);
            ctx.log('ordering', 'Order total verified at $0.00 — confirming…');
            finalButton.click();
            finalClicks += 1;
            await ctx.sleep(1400);
            continue;
          }
        }

        // 2) Try a free "Get" button first (English or Thai).
        if (getClicks < 2) {
          const getButton = ctx.findAction(
            [
              '[data-bi-name="get"]',
              '[data-bi-name*="Get" i]',
              '[data-automation-id*="get" i]',
              '[data-testid*="get" i]',
              ...ACTION_SELECTORS,
            ],
            GET_KEYWORDS,
          );
          if (getButton) {
            const scope =
              getButton.closest(
                '[data-bi-name*="buy" i], [data-bi-name*="get" i], [data-automation-id*="buy" i], [data-testid*="buy" i], [class*="Purchase" i], [class*="BuyBox" i]',
              ) || getButton.parentElement;
            const freeCheck = ctx.verifyFreeListing({ root: scope });
            if (!freeCheck.ok) ctx.block('paid_total', freeCheck.message);
            const late = ctx.checkBlockers();
            if (late) ctx.block(late.reason, late.message);
            ctx.log('claiming', 'Choosing Get on the Xbox / Microsoft Store listing…');
            getButton.click();
            getClicks += 1;
            await ctx.sleep(1400);
            continue;
          }
        }

        // 3) A paid listing displayed at $0.00 / 100% off may require the Buy
        //    flow with a $0.00 order total. Never click it without that proof.
        if (purchaseClicks < 1) {
          const buyButton = ctx.findAction(
            [
              '[data-bi-name="buy"]',
              '[data-bi-name*="Buy" i]',
              '[data-automation-id*="buy" i]',
              '[data-testid*="buy" i]',
              ...ACTION_SELECTORS,
            ],
            PURCHASE_KEYWORDS,
          );
          if (buyButton) {
            const scope =
              buyButton.closest(
                '[data-bi-name*="buy" i], [data-automation-id*="buy" i], [data-testid*="buy" i], [class*="Purchase" i], [class*="BuyBox" i]',
              ) || document;
            const freeCheck = ctx.verifyFreeListing({ root: scope });
            if (!freeCheck.ok) ctx.block('paid_total', freeCheck.message);
            const late = ctx.checkBlockers();
            if (late) ctx.block(late.reason, late.message);
            ctx.log('claiming', 'The listing is verified at 100% off — opening the $0.00 purchase flow…');
            buyButton.click();
            purchaseClicks += 1;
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
        "We couldn't find Xbox / Microsoft Store's Get or order confirmation controls, or couldn't verify a $0.00 total. The layout may have changed, or the offer may have ended.",
      );
    },
  });
})();