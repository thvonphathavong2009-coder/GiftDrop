/**
 * GiftDrop — Steam free-to-keep claim flow.
 * Clicks "Add to Account" on verified free-to-keep app pages and waits for
 * Steam's owned / Play state. Pauses safely at login, 2FA and CAPTCHA walls.
 *
 * v1.0.1: bilingual English + Thai labels ("เพิ่มลงในบัญชี", "รับเกม", "ฟรี",
 * "Add to Account") and Thai success / owned states, with an 8 s wait for the
 * purchase-area CTA before falling back to a page-wide keyword search.
 */
(() => {
  'use strict';
  const engine = globalThis.__giftdropClaimEngine;
  if (!engine) return;

  const SUCCESS_TEXT =
    /you already own|already in your (?:steam )?library|already in your account|this (?:item|game|package) is already in your (?:account|library)|added to your account|successfully added|is now in your library|thank you for your purchase|purchase complete|free license added|คุณเป็นเจ้าของ(?:เกม|รายการ|แพ็กเกจ)?นี้(?:อยู่)?แล้ว|อยู่ใน(?:คลัง|ไลบรารี)(?:เกม)?ของคุณแล้ว|อยู่ในบัญชีของคุณแล้ว|เพิ่ม(?:รายการ|เกม)?ลงในบัญชีของคุณแล้ว|เพิ่มลงใน(?:คลัง|ไลบรารี)(?:ของคุณ)?แล้ว|ขอบคุณสำหรับการซื้อ|การซื้อเสร็จสมบูรณ์|ได้รับสิทธิ์การใช้งานฟรีแล้ว/i;

  const ADD_KEYWORDS = [
    'add to account',
    'เพิ่มลงในบัญชี',
    'รับเกม',
    'ฟรี',
    'add to library',
    'add to my account',
    'get',
    'claim',
    'get it free',
    'รับ',
    'รับฟรี',
    'รับเลย',
    'เพิ่มในบัญชี',
    'เพิ่มลงในคลัง',
  ];
  const FOLLOWUP_KEYWORDS = [
    'add to account',
    'purchase for myself',
    'place order',
    'confirm order',
    'complete purchase',
    'continue',
    'confirm',
    'เพิ่มลงในบัญชี',
    'ทำการสั่งซื้อ',
    'สั่งซื้อ',
    'ยืนยัน',
    'ยืนยันการสั่งซื้อ',
    'รับเลย',
    'ดำเนินการต่อ',
  ];
  const OWNED_KEYWORDS = [
    'play now',
    'play',
    'install',
    'installed',
    'in library',
    'owned',
    'already owned',
    'เล่น',
    'เล่นเลย',
    'ติดตั้ง',
    'อยู่ในไลบรารี',
    'เป็นเจ้าของแล้ว',
  ];

  const ADD_SELECTORS = [
    '.game_area_purchase a.btn_green_steamui',
    '.game_area_purchase a.btn_green_action',
    '.game_area_purchase a[href*="addToCart(" i]',
    '.game_area_purchase a',
    '.game_area_purchase button',
    '.game_purchase_action a',
    '.game_purchase_action button',
    '#game_area_purchase a',
    '#game_area_purchase button',
    'a[href*="addToCart(" i]',
  ];
  const ACTION_SELECTORS = ['button', 'a', '[role="button"]', 'input[type="button"]', 'input[type="submit"]'];

  engine.start({
    platform: 'steam',
    totalSelectors: [
      '.cart_final_price',
      '.checkout_totals .price',
      '.total_price',
      '#cart_total',
      '.cart_total',
      '[data-testid="cart-total"]',
    ],
    blockers: {
      login: {
        linkTexts: ['login', 'sign in', 'เข้าสู่ระบบ', 'ลงชื่อเข้าใช้'],
      },
    },
    async isSuccess(ctx) {
      const text = ctx.bodyText();
      if (SUCCESS_TEXT.test(text)) return true;
      const owned = ctx.findAction(
        [
          '.game_area_purchase a',
          '.game_area_purchase button',
          '.game_purchase_action a',
          '.game_purchase_action button',
          '#game_area_purchase a',
          '#game_area_purchase button',
          '.game_page_autocollapse_cta a',
          ...ACTION_SELECTORS,
        ],
        OWNED_KEYWORDS,
      );
      return Boolean(owned);
    },
    async flow(ctx) {
      const deadline = Date.now() + 30000;
      let clickedAdd = false;
      let followupClicks = 0;

      while (Date.now() < deadline) {
        if (await ctx.config.isSuccess(ctx)) {
          ctx.markSuccess();
          return;
        }

        const blocker = ctx.checkBlockers();
        if (blocker) ctx.block(blocker.reason, blocker.message);

        if (!clickedAdd) {
          // Prefer the real purchase-area control (English or Thai). Wait a
          // few seconds for late-hydrated purchase boxes before searching the
          // whole page by keyword.
          let addButton = await ctx.waitForAction(ADD_SELECTORS, ADD_KEYWORDS, { timeout: 4000, interval: 250 });
          if (!addButton) addButton = ctx.findAction(ACTION_SELECTORS, ADD_KEYWORDS);

          if (addButton) {
            const scope =
              addButton.closest(
                '.game_area_purchase_game_wrapper, .game_area_purchase, #game_area_purchase, .game_purchase_action',
              ) || addButton.parentElement;
            const freeCheck = ctx.verifyFreeListing({ root: scope });
            if (!freeCheck.ok) ctx.block('paid_total', freeCheck.message);
            const lateBlocker = ctx.checkBlockers();
            if (lateBlocker) ctx.block(lateBlocker.reason, lateBlocker.message);

            ctx.log('claiming', 'Adding the free-to-keep package to your Steam account…');
            addButton.click();
            clickedAdd = true;
            await ctx.sleep(1500);
            continue;
          }
        } else {
          // Some flows ask for one confirmation inside the page.
          const followup = await ctx.waitForAction(ACTION_SELECTORS, FOLLOWUP_KEYWORDS, { timeout: 600, interval: 200 });
          if (followup && followupClicks < 2) {
            ctx.assertZeroTotal({ require: true });
            const lateBlocker = ctx.checkBlockers();
            if (lateBlocker) ctx.block(lateBlocker.reason, lateBlocker.message);
            ctx.log('ordering', 'Confirming the $0.00 Steam package…');
            followup.click();
            followupClicks += 1;
            await ctx.sleep(1300);
            continue;
          }
        }

        await ctx.sleep(350);
      }

      if (await ctx.config.isSuccess(ctx)) {
        ctx.markSuccess();
        return;
      }
      const finalBlocker = ctx.checkBlockers();
      if (finalBlocker) ctx.block(finalBlocker.reason, finalBlocker.message);
      ctx.block(
        'dom_mismatch',
        "We couldn't find Steam's Add to Account control or confirm the claim. The storefront layout may have changed, or the offer may have ended.",
      );
    },
  });
})();