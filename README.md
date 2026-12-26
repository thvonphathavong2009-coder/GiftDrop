# GiftDrop

**Temporarily 100% off paid games, collected in one calm galaxy dashboard.**

GiftDrop is a desktop-only Chrome/Edge extension (Manifest V3, Load Unpacked, no backend) that finds **temporarily 100% off paid games** across Epic Games Store, Steam, Xbox/Microsoft Store and GOG, then helps you claim them using the storefront sessions already signed in to your browser.

`v1.0.1` · `Manifest V3` · `MIT License` · `No build step` · `No server`

## Screenshots

![GiftDrop dashboard showing the galaxy library in Demo mode with game cards and the control sidebar](docs/screenshots/dashboard.png)

*Dashboard in built-in Demo mode: galaxy library on the left, chat-style control sidebar on the right.*

![GiftDrop Game Detail Dynamic Island for a demo game with Claim and Skip buttons and a proximity glow on the Claim button](docs/screenshots/dynamic-island.png)

*Game Detail Dynamic Island (Liquid Glass modal): price comparison, status, safety note and the Claim action.*

> Both screenshots were captured from the real unpacked extension in **Demo mode** at 1440×900. Demo games are original sample titles; nothing is claimed or purchased.

## What GiftDrop does

- **Finds real temporary giveaways:** it reads public storefront feeds/APIs and only keeps paid games whose price is currently 0 with a verified 100% discount and a future expiry. Permanent free-to-play games, demos, betas, free weekends and unverifiable offers are dropped.
- **Shows everything in one dashboard:** a black-purple galaxy library with game cards, cover art, platform badges, expiry countdowns and statuses. Opening a card shows the **Game Detail Dynamic Island** with original price, FREE, savings and the available action.
- **Helps you claim safely:** **Claim** opens the storefront page in a tab and walks the free-claim flow with a shared injected engine. It never types passwords or solves CAPTCHAs, and it only confirms an order when the storefront shows a verified `$0.00` total. Epic Games Store, Steam, Xbox and GOG flows understand both Thai and English labels.
- **Optional Auto-Claim:** queues available drops in the background with human-like pacing (6-12 seconds between items). Off by default.
- **Stays local:** all game data, settings, history and claim state live in `chrome.storage.local`. Login checks only look for the presence of a storefront cookie in memory; cookie values are never stored or sent anywhere. There is no server, account, analytics or external database.

### ภาพรวมโปรแกรม (ภาษาไทย)

GiftDrop คือส่วนขยาย Chrome/Edge สำหรับเดสก์ท็อป (Manifest V3, โหลดแบบ Unpacked, ไม่ต้องมีเซิร์ฟเวอร์) ที่ช่วยรวมเกมเสียเงินซึ่งกำลังลด 100% แบบชั่วคราวจาก Epic Games Store, Steam, Xbox/Microsoft Store และ GOG มาไว้ในแดชบอร์ดเดียว แล้วช่วยพาไปกดรับเกมด้วยเซสชันที่คุณล็อกอินอยู่ในเบราว์เซอร์อยู่แล้ว

- ค้นหาเฉพาะดีล 100% แบบมีวันหมดอายุจริง ไม่รวมเกมฟรีถาวร เดโม เบต้าหรือส่วนลดปลอม
- แดชบอร์ดธีมกาแล็กซีสีดำ-ม่วง พร้อมการ์ดเกม ป้ายแพลตฟอร์ม นับถอยหลัง และสถานะของแต่ละเกม
- คลิกการ์ดเพื่อเปิด **Game Detail Dynamic Island** ดูราคาเดิม ส่วนลด และปุ่มกดรับ
- กดรับเกมแบบ Manual หรือเปิด Auto-Claim ให้จัดคิวอัตโนมัติ โดยมีตัวป้องกันการจ่ายเงินและหยุดรอเมื่อเจอ Login / 2FA / CAPTCHA
- รองรับข้อความปุ่มภาษาไทยและอังกฤษสำหรับ Epic, Steam, Xbox และ GOG รวมถึง redirect ของ GOG และ iframe ของ Epic/Xbox
- ข้อมูลทั้งหมดเก็บในเครื่อง ไม่มีเซิร์ฟเวอร์ ไม่มี analytics และไม่เก็บหรือส่งค่าคุกกี้ รหัสผ่าน หรือรหัส 2FA

## Quick start (English)

1. Download or clone this repository, or download the release ZIP and extract it. Keep the folder that contains `manifest.json`.
2. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge) on a desktop.
3. Turn on **Developer mode**.
4. Choose **Load unpacked** and select this folder (the one containing `manifest.json`). Do not select the ZIP file itself.
5. Pin GiftDrop and click its toolbar icon. GiftDrop opens (or focuses) the full-screen dashboard tab.
6. On first open GiftDrop runs a live scan. To explore the interface without waiting for a live giveaway, open **More Settings & Permissions** and turn on **Demo mode (sample library)**. Demo cards are original samples and never mix with live drops.

Requires a desktop Chromium browser (Chrome/Edge 109+). The layout is designed for desktop widescreen (optimised around 1440×900); a notice is shown on narrow windows.

## เริ่มต้นใช้งาน (ภาษาไทย)

1. ดาวน์โหลดหรือ clone โฟลเดอร์นี้จาก GitHub หรือดาวน์โหลดไฟล์ ZIP แล้วแตกไฟล์ ให้เห็นโฟลเดอร์ที่มี `manifest.json` อยู่ข้างใน
2. เปิด `chrome://extensions` (Chrome) หรือ `edge://extensions` (Edge) บนคอมพิวเตอร์
3. เปิดสวิตช์ **Developer mode** ที่มุมขวาบน
4. กด **Load unpacked** แล้วเลือกโฟลเดอร์ `GiftDrop` ที่มีไฟล์ `manifest.json` อยู่ด้านใน (อย่าเลือกตัวไฟล์ ZIP)
5. ปักหมุดไอคอน GiftDrop ที่แถบเครื่องมือ แล้วคลิกเพื่อเปิด Dashboard เต็มหน้าจอ
6. ครั้งแรกตัวโปรแกรมจะสแกนข้อมูลจริงให้อัตโนมัติ หากต้องการดูตัวอย่างโดยไม่ต้องรอเกมแจกจริง ให้เปิด **More Settings & Permissions** แล้วเปิด **Demo mode (sample library)** เกมตัวอย่างจะไม่ปะปนกับเกมจริง

ต้องใช้ Chrome หรือ Edge เวอร์ชัน 109 ขึ้นไปบนเดสก์ท็อป หน้าจอออกแบบสำหรับความกว้างระดับ 1440×900 หากหน้าต่างแคบเกินไปจะมีข้อความแจ้งเตือน

## Using GiftDrop

### สรุปวิธีใช้ (ภาษาไทย)

- **การ์ดเกม:** แสดงเฉพาะเกมของแพลตฟอร์มที่เปิดใช้งาน แต่ละใบมีปกเกม ชื่อ แพลตฟอร์ม เวลาหมดอายุ และสถานะ `available`, `claiming`, `claimed`, `skipped` หรือ `action_required` คลิกการ์ดเพื่อเปิด Game Detail Dynamic Island
- **ใน Game Detail:** เกมที่พร้อมรับกด **Claim** ได้เลย หรือกด **Skip** เพื่อข้าม เกมที่ติด blocker จะมีปุ่ม **Recheck & resume** กับลิงก์ไปหน้าร้าน เกมที่รับแล้ว/ข้ามแล้วยังดูย้อนหลังได้และกดคืนสถานะได้
- **แถบด้านขวา:** ตั้งชื่อโปรไฟล์ เปิด/ปิดแต่ละแพลตฟอร์ม กด **Scan now** เปิด Auto-Scan เลือกช่วงเวลา (1/3/6/12/24 ชม.) เปิด Auto-Claim เลือกโหมดรัน (`Browser startup` หรือ `On dashboard open`) และเปิด **More Settings & Permissions** เพื่อจัดการสิทธิ์โฮสต์, การแจ้งเตือน, รวม DLC และ Demo mode
- **Demo mode:** ใช้เกมตัวอย่าง 9 เกมในเครื่อง จำลองการรับเกมโดยไม่เปิดแท็บร้านค้าและไม่ขอสิทธิ์โฮสต์ ปิดแล้วกลับสู่คลังจริงได้ทันที
- **ความปลอดภัย:** ระบบไม่กรอกรหัสผ่าน ไม่แก้ CAPTCHA และไม่ขอรหัส 2FA จะยืนยันคำสั่งซื้อก็ต่อเมื่อยอดรวมเป็น `$0.00` เท่านั้น หากยอดไม่เป็นศูนย์จะหยุดเป็น `paid_total`
- **ปุ่มปิด:** ทุกหน้าต่างปิดได้ด้วยปุ่ม **Close**, คลิกฉากหลัง หรือกด `Esc`

### Library and game details

- Only enabled platforms appear. Each card shows cover, title, platform badge, expiry countdown and status (`available`, `claiming`, `claimed`, `skipped` or `action_required`).
- Click a card (or press Enter/Space on it) to open the Liquid Glass **Game Detail Dynamic Island**: original price vs **FREE**, savings, status, expiry, source facts and the primary action.
- `available` offers can be claimed or skipped. `claimed` and `skipped` cards stay visible with their status and can be restored or viewed. `action_required` cards open a recovery view with **Recheck & resume** and the storefront tab link.
- Expired cards auto-hide, and countdowns refresh every minute. Claimed history remains available after a giveaway ends.
- All modals close with the explicit **Close** button, a backdrop click, or `Esc`.

### Sidebar controls

1. **User profile** - loads the Chrome profile name/email locally where available, with an editable local display name fallback.
2. **Platform toggles** - Epic Games, Steam, Xbox and GOG. Each row has a logo, local login-status dot and green/grey toggle. Turning a platform off hides its cards and stops future work for it; cached data stays dormant.
3. **Settings & Scanner** - manual **Scan** (animated, concurrency-locked), **Auto-Scan** toggle, interval (`1h`, `3h`, `6h`, `12h`, `24h`), last/next scan timestamps, **Auto-Claim** green/grey toggle, and **Run Mode** (`Browser startup` or `On dashboard open`).
4. **More Settings & Permissions** island - optional storefront host permissions, desktop notifications, `includeDlc`, and **Demo mode**.

### Demo mode vs live mode

- **Live mode (default)** uses the public feeds listed below and only shows paid games whose temporary 100% discount and expiry can be verified. Unsupported or unverifiable offers are dropped rather than guessed.
- **Demo mode** swaps in nine original sample games with local SVG covers and seeded statuses (`available`, `claimed`, `skipped`, `action_required`). Claims are simulated (about 1.4 s each); no storefront tab is opened, no network data is replaced, and no host permission is requested. Turning demo mode off restores the live library.
- Demo and live libraries are cached separately, so switching modes does not overwrite the other library.

### Claiming and safety rules

- **Manual claim:** open a card and choose **Claim**. GiftDrop opens/focuses a claim tab, injects the shared claim engine plus the platform script, and walks the storefront's free-claim flow using your existing browser session. Epic and Xbox inject into every permitted frame; for those platforms the background also re-injects into all frames a few times during the first seconds of a claim so a checkout / buy-box iframe that mounts after the first click picks up the same run. Already-injected frames ignore duplicate starts.
- **Auto-Claim:** when enabled, available drops are queued sequentially in background tabs with a human-like 6-12 s delay. A successful claim closes the tab, writes to `history`, refreshes status and sends a desktop notification if enabled. Auto-Claim is off by default.
- **Safety guard:** the engine never types credentials, solves CAPTCHAs or asks for 2FA codes. Before any order-confirming click it requires a verified $0.00 total; if a non-zero total is detected it stops with `paid_total` and never places a paid order.
- **Action required fallback:** login wall, 2FA, CAPTCHA, age gate, missing expected controls (`dom_mismatch`), an external page or missing site access stops that item as `action_required`. The storefront tab is left open/focused so you can finish the step yourself. A blocked item does not stall the rest of the queue indefinitely.
- **Resume:** after clearing the blocker (for example signing in), choose **Recheck & resume** on the card. Re-engagement is limited to blocker-cleared reasons and capped at 3 automatic attempts; hard stops such as `paid_total` and `dom_mismatch` never re-engage automatically.
- **Closing the tab:** if a background claim tab is closed while an item is `claiming`, that item resets to `available` instead of staying stuck.

### What's new in v1.0.1

- **Proximity Border Glow fix:** the glow is bound only to real controls (enabled buttons, links, `[role="button"]`, game cards and toggles). The outer Liquid Glass island, backdrop, modal containers and toasts are never glow targets and carry no pointer listeners. Coordinates come from the hovered control's own rect, and `mouseleave` / `pointerleave` / blur hide the glow immediately and reset it.
- **Epic Games Store Thai auto-claim:** stable `data-testid` hooks are tried first, then Thai and English labels for both the store CTA and the order confirmation (see the keyword lists below). Dynamic injection now targets every permitted frame for Epic, and late-mounted checkout iframes pick up the active run.
- **Steam, Xbox and GOG:** Thai + English keyword matching with safe fallbacks; Xbox also searches same-origin Microsoft Store buy-box iframes; GOG keeps watching across the main-page to giveaway redirect. Sub-frames never report a final "controls not found": only real blockers, non-zero totals or success are reported from any frame.
- **No new permissions or static content scripts:** storefront hosts remain optional, and the $0.00 order-total guard is unchanged.

#### v1.0.1 bilingual claim labels

| Platform | CTA keywords (examples) | Checkout / confirmation keywords (examples) |
| --- | --- | --- |
| Epic Games Store | `get`, `claim`, `free`, `รับ`, `รับเกม`, `ดาวน์โหลดฟรี` | `place order`, `confirm`, `ทำการสั่งซื้อ`, `สั่งซื้อ`, `ยืนยัน`, `รับเลย` |
| Steam | `add to account`, `get`, `claim`, `เพิ่มลงในบัญชี`, `รับเกม`, `ฟรี` | `add to account`, `place order`, `confirm`, `ทำการสั่งซื้อ`, `ยืนยัน`, `รับเลย` |
| Xbox / Microsoft Store | `get`, `claim`, `รับ`, `รับเกม`, `ดาวน์โหลดฟรี` | `place order`, `confirm`, `pay now`, `สั่งซื้อ`, `ยืนยันการสั่งซื้อ`, `ชำระเงิน` |
| GOG | `add to library`, `claim`, `yes, and claim the game`, `รับเลย`, `เพิ่มลงในคลัง` | `checkout`, `place order`, `confirm`, `ยืนยันการสั่งซื้อ`, `ชำระเงิน`, `รับเลย` |

Owned / already-in-library states are recognized in both languages too (for example `เป็นเจ้าของแล้ว`, `อยู่ในไลบรารี`, `owned`, `in library`). Labels are matched case-insensitively with whitespace ignored so Thai text split across spans or line breaks still matches.

## Feeds, adapters and strict filter

| Platform | Primary source(s) | Notes |
| --- | --- | --- |
| Epic Games | Epic public `freeGamesPromotions` feed | Original paid value is cross-checked against GamerPower's Epic list because Epic's active-promotion feed reports `originalPrice = 0`; GamerPower is also the fallback if the official feed is unreachable. |
| Steam | Steam public search (`maxprice=free&specials=1`), `appdetails`, and the store page's `free_to_keep_ends` marker | Only games with a positive initial price, final price 0, 100% discount and a verified future free-to-keep end timestamp pass. GamerPower is the fallback if search/detail calls fail. |
| Xbox | GamerPower Xbox One public list | Microsoft has no reliable public feed for temporary 100%-off paid Xbox games, so only GamerPower rows with a numeric paid worth, Xbox platform tag, Game type and future end date pass. |
| GOG | GOG home `sections` giveaway feed + public catalog + product prices API | A GOG catalog row is accepted only when the feed supplies an explicit future promotion end timestamp. GamerPower's GOG list is the fallback. |

Every candidate goes through the strict filter in `background/adapters/filter.js`:

- platform enabled; `originalPrice > 0`; `finalPrice === 0`; discount at least 100%; explicit temporary flag and future expiry timestamp;
- reject permanent free-to-play / permanently free items, demos, playtests, betas, trials, free weekends, and IDs already in `history`;
- standalone DLC/add-ons are rejected unless **Include DLC & add-ons** is on; soundtrack/currency/cosmetic-only items stay excluded even then;
- candidates are deduplicated and sorted by soonest expiry.

A failed adapter keeps the cached games for that platform and shows a short error in the sidebar; a successful scan replaces stale `available` rows while preserving cached `claimed`/`skipped`/`action_required` rows until they expire or are removed.

## Permissions and privacy

| Permission | Why it is used |
| --- | --- |
| `storage` | Stores `userProfile`, `settings`, `platforms`, `games`, `history`, `scannerState` and the runtime `claimQueue`/`modeCaches` in `chrome.storage.local`. |
| `alarms` | Periodic Auto-Scan schedule and claim-flow watchdog/backup nudge. |
| `tabs` | Opens/focuses the dashboard and claim tabs, monitors tab closure and navigation, focuses a blocked claim for you. |
| `cookies` | Local-only login detection: checks whether a session cookie with a non-empty value exists for each storefront. Cookie values stay in memory and are never stored or transmitted. |
| `notifications` | Optional desktop notification when a claim completes. |
| `identity`, `identity.email` | Fills the local profile display name/email from the Chrome profile where available. |
| `scripting` | Injects `content-scripts/claim-engine.js` and the selected platform script into the storefront tab during a claim. |

- **Required host permissions** cover only the public data feeds/APIs: Epic's static store backend, `store.steampowered.com`, `sections.gog.com`, `catalog.gog.com`, `api.gog.com` and `www.gamerpower.com`.
- **Optional host permissions** cover storefront pages used to click through a claim: Epic storefront/login, `www.gog.com`, Microsoft/Xbox storefronts. They are not needed for scanning. GiftDrop requests them from a user gesture (Claim/Resume or **More Settings & Permissions**); if access is missing, the item stops as `action_required` with `permission_required` and can be resumed after access is granted. Steam is already in required hosts for public data and claim automation.
- GiftDrop has no server, analytics, accounts or external database. It does not transmit cookie values, credentials, 2FA codes or browsing data anywhere. Storefront claims happen only in your own browser session.

## Code study guide (คู่มือศึกษาและดัดแปลงโค้ด)

GiftDrop ตั้งใจทำเป็นโปรเจกต์เปิดให้อ่านและนำไปศึกษา: เป็น JavaScript แบบ ES modules ล้วน ๆ ไม่มี build step ไม่มี dependency ใน `package.json` และไม่มีเซิร์ฟเวอร์ ทุกอย่างที่รันคือไฟล์ในโฟลเดอร์นี้โหลดโดย Chrome/Edge โดยตรง

### เริ่มอ่านโค้ดจากตรงไหน (ภาษาไทย)

1. **เริ่มจากภาพรวม:** เปิด `manifest.json` ดูว่ามี permission อะไรบ้าง แล้วเปิด `shared/constants.js` เพื่อดูค่าเริ่มต้น รายชื่อแพลตฟอร์ม สถานะ และเวลาของ claim
2. **ตามเส้นทางการสแกน:** เปิด `background/service-worker.js` (router และ lifecycle) ต่อด้วย `background/scanner.js` (คิว/ล็อกการสแกน) แล้วตามไปที่ `background/adapters/epic.js`, `steam.js`, `xbox.js`, `gog.js` และ `filter.js` เพื่อดูว่าอะไรถูกเรียกว่าเกมฟรีจริง
3. **ตามเส้นทางการรับเกม:** เปิด `background/claim-manager.js` (คิว, เปิด/ปิดแท็บ, fallback, resume) ต่อด้วย `content-scripts/claim-engine.js` (ตัวช่วยค้นหาปุ่ม, ตรวจ blocker, ตรวจยอด `$0.00`, ฟังการเปลี่ยนแปลง DOM) แล้วจึงอ่านสคริปต์รายร้านทั้งสี่
4. **อ่านส่วนหน้าจอ:** เปิด `dashboard/index.html` → `dashboard/styles/theme.css` (สีและเลย์เอาต์) → `dashboard/styles/motion.css` (แอนิเมชันและ glow) → `dashboard/scripts/effects.js` (ดาว, proximity glow, supernova) → `dashboard/scripts/island.js` (เปิด/ปิด Dynamic Island) → `dashboard/scripts/app.js` (เรนเดอร์การ์ดและจัดการการตั้งค่า)
5. **ข้อมูลและ Demo:** `shared/storage.js` อธิบายวิธีอ่าน/เขียน storage แบบมี transaction และ `shared/demo-data.js` เก็บเกมตัวอย่างทั้ง 9 เกม
6. **ทดลองอย่างปลอดภัย:** เปิด Demo mode แล้วแก้ CSS/ข้อความ/ตรรกะในเครื่องก่อน ไม่ต้องใช้บัญชีร้านค้าหรือเน็ต

### Codebase map

| Path | What it does | เริ่มดูตรงนี้เมื่อ |
| --- | --- | --- |
| `manifest.json` | MV3 manifest: permissions, required hosts, optional storefront hosts, service worker entry, CSP. | อยากรู้ว่า extension ขอสิทธิ์อะไรและเริ่มทำงานจากไฟล์ไหน |
| `shared/constants.js` | Platforms, defaults, statuses, claim reasons, `CLAIM_TIMING`, sanitizers and `EXTENSION_VERSION`. | จะปรับเวลา/ค่าเริ่มต้น/เพิ่มแพลตฟอร์ม |
| `shared/storage.js` | `chrome.storage.local` helpers, serialized transactions, cross-tab broadcast. | จะอ่าน/เขียน state หรือเพิ่มคีย์ใหม่ |
| `shared/demo-data.js` | Nine original demo games and the demo merge rules. | จะแก้หรือเพิ่มเกมตัวอย่าง |
| `background/service-worker.js` | Extension lifecycle, message router, toolbar action, alarms, permission helpers. | จะเพิ่มข้อความ/คำสั่งใหม่จากหน้า Dashboard |
| `background/scanner.js` | Scan orchestration, in-flight lock, scheduling, cache merge. | จะปรับลำดับการสแกนหรือการเก็บแคช |
| `background/claim-manager.js` | Manual/auto claim queue, tab lifecycle, frame injection, fallback/resume, history. | จะแก้พฤติกรรมการรับเกมหรือคิว |
| `background/auth-checker.js` | Local cookie-presence login detector (never stores cookie values). | จะดูว่าตรวจสอบล็อกอินอย่างไร |
| `background/adapters/*.js` | Feed/API adapters for Epic, Steam, Xbox, GOG, GamerPower plus `filter.js` and `index.js`. | จะเพิ่มแหล่งข้อมูลหรือปรับกฎกรองเกม |
| `content-scripts/claim-engine.js` | Shared engine injected into storefront tabs: bilingual matching, iframe-aware search, blockers, `$0.00` guard, fallback watcher. | จะแก้การตรวจจับปุ่ม/ยอดเงิน/ตัวหยุด |
| `content-scripts/epic.js`, `steam.js`, `xbox.js`, `gog.js` | Per-storefront flows, selectors, keywords and success checks. | จะอัปเดตปุ่มหรือขั้นตอนของร้านนั้น ๆ |
| `dashboard/index.html` | Full-screen dashboard shell. | จะเพิ่มโครงสร้างหน้าจอใหม่ |
| `dashboard/styles/theme.css` | Galaxy theme, layout, toggles, Liquid Glass islands, responsive notice. | จะเปลี่ยนสี ขนาด หรือเลย์เอาต์ |
| `dashboard/styles/motion.css` | Star twinkle, proximity glow, spring buttons, supernova, island motion. | จะปรับแอนิเมชันหรือ glow |
| `dashboard/scripts/app.js` | State sync, rendering, settings, permissions, card actions and claim UI. | จะแก้ข้อความหรือพฤติกรรมบน Dashboard |
| `dashboard/scripts/island.js` | Dynamic Island controller (focus, Esc, backdrop, body state). | จะแก้การเปิด/ปิด modal |
| `dashboard/scripts/effects.js` | Galaxy canvas stars, control-only proximity glow, supernova particles and toast cleanup. | จะแก้เอฟเฟกต์หรือเงื่อนไขว่า element ไหนเรืองแสงได้ |
| `docs/screenshots/` | README screenshots captured from Demo mode. | ใช้ประกอบเอกสารหรืออัปเดตภาพเมื่อ UI เปลี่ยน |
| `assets/` | Extension icons, bundled Noto Sans Thai fonts (with OFL), original SVG covers and storefront logos. | จะเปลี่ยนไอคอน ปกเกม หรือฟอนต์ |

### Common modification recipes

| อยากแก้อะไร | แก้ที่ไหน | จุดสำคัญ |
| --- | --- | --- |
| เพิ่ม/แก้คำปุ่มภาษาไทยหรืออังกฤษ | `content-scripts/epic.js` (`GET_KEYWORDS`, `FINAL_KEYWORDS`), `steam.js` (`ADD_KEYWORDS`, `FOLLOWUP_KEYWORDS`), `xbox.js` (`GET_KEYWORDS`, `PURCHASE_KEYWORDS`, `ORDER_CONFIRM_KEYWORDS`), `gog.js` (`DIRECT_KEYWORDS`, `CART_ENTRY_KEYWORDS`, `CHECKOUT_KEYWORDS`) | ตัวจับข้อความไม่สนตัวพิมพ์เล็ก/ใหญ่และช่องว่าง อย่าลบตัวป้องกันยอด `$0.00` และทดสอบกับ DOM ตัวอย่างก่อน |
| เพิ่ม selector ปุ่มหรือ hook ของร้าน | `*_SELECTORS`, `FINAL_FIRST_SELECTORS`, `GET_FIRST_SELECTORS`, `ACTION_SELECTORS`, `SCOPE_SELECTOR` ในสคริปต์แพลตฟอร์ม | ให้ selector ที่ไม่ขึ้นกับภาษามาก่อนเสมอ แล้วจึง fallback เป็นข้อความ ระวังอย่าให้ปุ่มยืนยันถูกมองเป็นปุ่มรับเกม |
| ปรับเวลาคิว/เวลารอปุ่ม | `CLAIM_TIMING` ใน `shared/constants.js`; `FRAME_REFRESH_DELAYS_MS` ใน `background/claim-manager.js`; `OPEN_SCAN_THROTTLE_MS` | เวลาของ Auto-Claim ตั้งใจให้เว้น 6-12 วินาที และควรคงตัวป้องกันยอดเงินไว้ |
| เปลี่ยนสีหรือธีม | `:root` และคอมโพเนนต์ใน `dashboard/styles/theme.css` | ใช้ตัวแปร CSS เดิมเพื่อรักษาความสม่ำเสมอและ contrast |
| ปรับ Proximity Glow | `INTERACTIVE_SELECTOR`, `GLOW_EXCLUDE_SELECTOR` และ `initProximityGlow()` ใน `dashboard/scripts/effects.js`; `.glow-target` ใน `dashboard/styles/motion.css` | ให้คลาสอยู่เฉพาะคอนโทรลที่กดได้จริง คิดพิกัดจาก `currentTarget.getBoundingClientRect()` และซ่อนเมื่อเมาส์ออก |
| เพิ่มหรือแก้แหล่งข้อมูลเกม | `background/adapters/*.js` แล้วลงทะเบียนใน `background/adapters/index.js`; กฎรวมอยู่ที่ `filter.js` | ต้องพิสูจน์ราคาเดิมมากกว่า 0, ราคาปัจจุบัน 0, ส่วนลด 100% และวันหมดอายุในอนาคต |
| ปรับ Demo mode | `shared/demo-data.js`, ปกใน `assets/covers/`, และข้อความใน `dashboard/scripts/app.js` | ต้องคงค่า `demo: true` ไว้เสมอเพื่อไม่ให้เกมตัวอย่างปะปนกับคลังจริง |
| เพิ่มข้อความ/ปุ่มใน Dashboard | `dashboard/scripts/app.js`, `dashboard/index.html`, สไตล์ใน `theme.css` | ใช้ `chrome.runtime.getURL(...)` กับ asset ภายในเครื่องเสมอ |

### Debugging tips

- After editing any file, open `chrome://extensions` and press the reload icon on GiftDrop; then reopen the dashboard.
- Background/service worker logs: on the GiftDrop card in `chrome://extensions`, click **Inspect views: service worker**.
- Content-script logs appear in the DevTools console of the storefront claim tab. Remember to check both the top frame and iframe contexts.
- Inspect stored state from the service worker console with `await chrome.storage.local.get(null)`. Reset only your own local test data before sharing a bug report.
- Use **Demo mode** for UI work and layout screenshots: it needs no live account, network or host permission.
- There is no build step or package manager. Edit files directly, reload the extension and test in Chromium.

### Good practices when you modify GiftDrop

- Never log, store or transmit cookie values, passwords, 2FA codes or browsing data.
- Keep the verified `$0.00` total guard before any order-confirming click.
- Keep storefront hosts in `optional_host_permissions`; scanning works without them.
- Do not add remotely hosted code, analytics or a backend. The manifest CSP is `script-src 'self'; object-src 'self'`.
- If a storefront changes its page, update selectors with fixtures and mention what was tested in your pull request.

## Architecture notes

- **Service worker** (`background/service-worker.js`, ES module) owns lifecycle events, message routing, profile/permission helpers, Auto-Scan alarms and a serialized write path. State changes are persisted through `shared/storage.js` transactions; slow tab waits never hold the storage mutex.
- **Scanner** (`background/scanner.js`) uses one in-flight scan lock. Manual scans, alarm scans, startup/open scans and mode/platform switches funnel through it; overlapping manual requests return `scan_in_progress`. Auto-Scan scheduling is recomputed from settings and last scan time.
- **Claim manager** (`background/claim-manager.js`) runs a single sequential queue (`claimQueue: {pending, active, nextRunAt, lastRunAt}`). Manual claims preempt pending/active auto work; disabling Auto-Claim or a platform cancels that queued work. Active claims track tab ID, trigger, start/deadline, injection state and re-engagement count. Tab closure during `claiming` resets the item to `available`.
- **Injected claim engine** (`content-scripts/claim-engine.js`) installs `globalThis.__giftdropClaimEngine` (`{ installed, start, diagnostics }`). Platform scripts call `engine.start(...)` with their selectors and flow callbacks. Each run gets a `ctx` object exposing bilingual label matching (`toLabelMatcher` / `keywordRegex`: exact, case-insensitive, whitespace-insensitive), `findAny` for language-independent hooks, `findAction` / `waitForAction`, and same-origin iframe-aware searches (`searchRoots`); cross-origin frames are handled by the engine injected into each frame. It reports `GD_CLAIM_PROGRESS`, `GD_CLAIM_RESULT` and `GD_FALLBACK_CLEARED`, and after an eligible blocker `startFallbackWatch` keeps watching locally for up to 15 minutes (`FALLBACK_WATCH_MS`) and signals when the blocker clears. `dom_mismatch`, `paid_total` and `external_page` are not in `REENGAGE_REASONS`, so they never auto-loop from that signal. In a sub-frame, a final `dom_mismatch` is kept silent so only the top frame reports missing controls; real blockers, non-zero totals and success are still reported from any frame.
- **Dashboard** (`dashboard/scripts/app.js`) subscribes to storage changes for cross-tab sync, renders only enabled live/demo rows for the active mode, updates countdowns on a 30 s slow tick and queue hints every second. Local assets resolve through `chrome.runtime.getURL(...)` so images/fonts work under the extension origin.
- **Effects** are GPU-friendly `transform`/`opacity` based and respect `prefers-reduced-motion`. Stars are drawn on a canvas; proximity glow binds `pointermove` / `mousemove` (and `pointerleave` / `mouseleave` to hide) directly to each eligible control, computes `--glow-x` / `--glow-y` relative to `e.currentTarget.getBoundingClientRect()`, and stops pointer-move propagation so nothing bubbles to the island; the supernova burst is spawned at the Claim click coordinates and self-cleans.

## Project layout

```text
GiftDrop/
  manifest.json                  MV3 manifest (module service worker, action, hosts)
  README.md
  LICENSE                        MIT license for the project
  .gitignore
  docs/
    screenshots/                 Dashboard and Dynamic Island UI screenshots
  assets/
    icons/                       Extension icons (16/48/128/256)
    fonts/                       Bundled Noto Sans Thai (Thai + Latin subsets) + OFL
    covers/                      Original local SVG demo covers + fallback cover
    logos/                       Epic, Steam, Xbox and GOG marks
  shared/
    constants.js                 Platforms, intervals, defaults, claim reasons, timing
    storage.js                   chrome.storage.local helpers + serialized transactions
    demo-data.js                 Nine original demo games and demo merge rules
  background/
    service-worker.js            Lifecycle, message router, alarms, toolbar action
    scanner.js                   Concurrency-locked scan orchestration, schedules, cache merge
    claim-manager.js             Manual/auto claim queue, tab lifecycle, fallback/resume, history
    auth-checker.js              Local cookie-presence login detector
    adapters/                    Epic, Steam, Xbox, GOG, GamerPower parsers + strict filter
  content-scripts/
    claim-engine.js              Shared injected engine: blockers, $0.00 total guard, fallback watcher
    epic.js / steam.js / gog.js / xbox.js   Per-storefront flows and selectors
  dashboard/
    index.html                   Full-screen dashboard shell
    styles/theme.css             Galaxy theme, layout, toggles, Liquid Glass islands, responsive notice
    styles/motion.css            Star twinkle, proximity glow, spring buttons, supernova, island motion
    scripts/app.js               State sync, rendering, settings, permissions, claims UI
    scripts/island.js            Dynamic Island controller (focus, Esc, backdrop, body state)
    scripts/effects.js           Galaxy canvas stars, rAF proximity glow, supernova particles
```

## Verification notes

The v1.0.1 build was checked on 2026-12-25 with real Chromium (Playwright 1.66, Chromium 160, unpacked extension) plus static and real-DOM content-script harnesses:

- **Static sanity:** all 23 JavaScript files compile (ES modules and classic scripts), manifest version is `1.0.1`, no files were added or removed versus v1.0.0, changed files are limited to the v1.0.1 scope, all sources decode as UTF-8, and every requested Thai/English keyword is present in its platform script. The manifest still has no `content_scripts` and keeps storefront hosts in `optional_host_permissions`.
- **Proximity glow E2E (real unpacked extension, 27/27 checks):** outer `.island`, `.island-backdrop`, glass and dialog containers carry no `glow-target` and no pointer listeners; all 9 demo cards, island buttons and sidebar toggles glow and track the pointer relative to their own rects; `mouseleave` hides the glow immediately (`opacity: 0`, `--glow: 0`, coordinates reset to `0px`); the island's decorative `::after` style is unchanged while the pointer moves over blank glass. Zero console and page errors.
- **Content-script real-DOM harness (46/46 checks):** the actual `claim-engine.js` + platform scripts are loaded into Chromium pages/iframes with a message-capturing stub. Covers Epic in Thai (`รับเกม` → `ทำการสั่งซื้อ` → Thai thank-you page), Epic `data-testid` controls with non-Thai/English labels, the guard that stops a checkout `[data-testid="purchase-cta-button"]` labeled "Place Order" from being clicked as a Get CTA, Epic same-origin and cross-origin iframes, sub-frame silence on missing controls, the non-zero-total guard with Thai Baht (฿199.00 stops before confirmation), Steam split Thai labels and Thai follow-up confirmation, Xbox Thai Get / confirm / owned states and same-origin iframe, GOG Thai `รับเลย`, GOG `Yes, and claim the game`, and the GOG SPA main → giveaway redirect.
- **Real background + iframe E2E (16/16 checks):** a test-only copy of the extension (optional storefront hosts pre-granted because headless Chromium cannot answer the native permission prompt; all sources identical) drives the shipped `claim-manager.js`. In the resume flow the real background navigates the storefront tab, injects all frames, clicks Thai `รับเกม`, the page then mounts a **late cross-origin `www.epicgames.com` checkout iframe**, the injected frame clicks Thai `ทำการสั่งซื้อ` at a verified ฿0.00 total, the game becomes `claimed`, history records a manual claim, the queue clears and the tab closes. A second run forces the first `allFrames` injection call to be refused and verifies the top-frame fallback plus later frame refresh still completes the same claim.
- **Open-source preparation (2026-12-26):** the two UI screenshots were captured from the real unpacked extension in Demo mode at 1440×900 with zero console/page errors; README image paths resolve relative to the repository root; `LICENSE` (MIT) and `.gitignore` were added; a scan for personal paths/names, emails, tokens and private keys in the repository tree found no matches; the existing v1.0.1 release ZIP was left untouched and its checksum still verifies.

### Not verified against live storefront accounts

- Real manual/auto claim clicks, checkout/success selectors and tab flows against an actual live eligible giveaway on each storefront (no live eligible item plus signed-in test account was available during this build). Content-script selectors are based on public page fixtures and real-DOM fixtures and may need updating if a storefront changes its layout.
- Live cross-origin Microsoft Store buy-box iframe behavior for Xbox (the same all-frames injection, late-frame refresh and same-origin iframe search used for Epic are exercised; Xbox's frame flow itself is covered with real-DOM fixtures and the shared engine harness).
- Real CAPTCHA / 2FA / login / age-gate / paid-total fallback against live storefront challenges (the blocker detection and `GD_FALLBACK_CLEARED` path are covered with real-DOM fixtures and mock engine configs).
- Native Chrome/Edge optional-host-permission prompts and real permission grants (the test copy pre-grants them; missing-permission handling remains covered by earlier harness checks).
- A live current GOG 100%-off catalog/giveaway item: the public GOG catalog did not expose an expiry-bearing free paid game at test time, so GOG's price parsing and adapter logic were verified with fixtures/parser tests; live GOG claim selectors remain unverified.

The extension has no build step and no runtime dependencies. The verification harness used Python 3.12+ with Playwright 1.66; Playwright is not required to load or use GiftDrop.

## Contributing

Issues and pull requests are welcome. If you find a storefront layout change, include the storefront, the visible button/step label, what GiftDrop reported and the fixture or screenshot you tested against. Keep changes small and privacy-preserving:

- Do not include personal data, cookie values, credentials, account emails or API tokens in issues, screenshots or commits.
- Keep the extension build-free and dependency-free where possible.
- Test your change in Demo mode or with your own local fixtures before opening a pull request.

## License

- Project code, documentation and original assets (demo covers, SVG logos drawn for this project, icons) are released under the **MIT License**. See [LICENSE](LICENSE).
- Bundled **Noto Sans Thai** fonts are licensed under the **SIL Open Font License 1.1** (`assets/fonts/OFL.txt`).
- Epic Games, Steam, Xbox/Microsoft and GOG names, logos and marks belong to their respective owners. GiftDrop is an independent utility and is not affiliated with, endorsed by or sponsored by any of them.

## Packaging

- Unpacked source: the repository root (select this folder in **Load unpacked**).
- Archive: `GiftDrop-v1.0.1.zip`, built with `manifest.json` at the archive root so extracting into a folder produces a ready-to-load directory. Attach it to the GitHub Release.
- Checksum: `GiftDrop-v1.0.1.sha256` contains the SHA-256 of the ZIP.