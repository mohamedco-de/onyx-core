# ProBot dashboard reference (measured, 23 Dec 2026)

Everything below was read off probot.io's own dashboard while signed in, either from screenshots or from computed styles in the live page. It is the target for the Onyx Core rebuild: same order, same shape, same feel, our content and our logo.

Screenshots: `/downloads/probot-ref/pb-*.png` (dashboard, stats, modules, automod, moderation, logs, welcome, tickets, account-settings, mobile-dashboard).

## Global

| Token | Value |
| --- | --- |
| Page background | `#12131A` |
| Card background | `#171821` |
| Card radius / padding / gap | `5px` / `28px` / `16px` below each card, no border, no shadow |
| Body font | `Inter, Arial, Helvetica`, 16px, line-height 24px, weight 400, colour `#FFFFFF` |
| Muted text | `#BCC2D2` (nav), `#8793AA` (labels, secondary copy) |
| Faint icon colour | `#424D64` |
| Accent (primary) | `#605CEB`; pressed/active tab `#534EE9` |
| Accent hover | `#4F4BD9` |
| Card title | 16px, weight 600, uppercase, letter-spacing ~1px, white |
| Field label | 12px, uppercase, letter-spacing 1.5px, `#8793AA` |
| Input | background `#0F1017`, 1px border `#2A2C3A`, radius 4px, height 44px, padding 12px 16px, text `#E5E7EB` |
| Primary button | `#605CEB`, white, height 40px, radius 4px, padding 6px 16px 7px, 16px, letter-spacing -0.2px |
| Secondary button | transparent, 1px border `#3A3D4E`, white text, height 40px, radius 4px |
| Sub-tab bar | each tab 47px tall, padding 0 32px, radius 3px; active `#534EE9`; inactive transparent, white text; 8px gaps |
| Toggle | 40×22 pill; on `#2ECC71` with white knob; off `#3A3D4E` |
| "New!" badge | `#FFFB00` background, black text, 11px, weight 700, radius 6px, padding 3px 6px |
| Table header | background `#2A2B38`, white 16px weight 600, cell padding 12px 16px |
| Table row | transparent, cell padding 12px 16px, no borders, no zebra |
| Empty state | one line of plain text, left aligned, 16px `#8793AA` ("There are no rules."). No illustration, no card |
| Icon set | line icons (Font Awesome regular/light), 24px in the main nav, 14px inline, `#424D64` when idle, white when active |

## Shell

Two columns: a 280px sidebar and the content column. No top header bar on desktop; the sidebar runs full height, the content scrolls.

**Sidebar**, top to bottom:

1. Wordmark: mark (rounded-square ProBot head) + "PROBOT" in 20px/600, letter-spacing 4px, white.
2. `← Back to Account` link, 15px, `#BCC2D2`, 16px padding.
3. Primary nav, one row per page: icon (24px, left, 30px inset) + label 15px `#BCC2D2`; row height 57px, radius 2px; active row: white text and `rgba(255,255,255,.06)` background. Items: Dashboard, Stats (+ yellow "New!"), Commands, Server Listing, Logs, Modules.
4. Group label (e.g. `MODERATION`): 11px uppercase, letter-spacing 1.2px, `#4E5766`, 30px left inset, ~14px top margin.
5. Module rows under the group: 14px, height 32px, padding 6px 16px 6px 30px, active = white + `rgba(255,255,255,.06)`. A small purple gem icon marks premium modules.
6. The module list is long (28 entries) and scrolls inside the sidebar; the scrollbar is thin and dark.

**Content column**

- Top strip: 60px tall. Left: the guild icon (60px, round) then the guild name 26px/600. Right: language switch (`us EN ▾`), avatar (32px), a logout arrow icon. The strip has no background of its own, it sits on `#12131A`.
- Below it a 720×90 ad slot, centred, then the page content at a max width of 934px, 28px card padding, cards stacked with 16px gaps.
- Page title on content pages is either a card title (`SERVER INFO`) or a breadcrumb: `Modules / Automod ?` where `Modules` is a purple link (`#605CEB`) and the current page is white, both 26px/600. On the right of that row: the module toggle with the label `Disable Module`.

## Pages

### Dashboard (`/manage/<id>`)
1. `SERVER INFO` card: five inline label/value pairs in a 3-column grid (`Members: 3`, `Categories: 2`, `Text Channels: 5`, `Voice Channels: 1`, `Roles: 0`); label `#8793AA` 16px, value white weight 600. Below: two purple text links with icons, `Copy Server ID` and `Need Help?`. Bottom right: a full-width-on-the-right primary button `View Server Stats` with a bar-chart icon.
2. `BOT SETTINGS` card: 2-column grid of labelled controls; a checkbox row (`Disable warnings for disabled commands/modules`) at the left, `Nickname` text input, `Command Prefix` input, `Manager Roles (Owner/Administrator Only)` select. Each block: label above input, `Update` primary button aligned right under it.

### Stats (`/stats`)
- H1 `Server stats` 26px/600 at the left, and at the right one line of muted meta: `Updated just now` + `ProBot has been collecting stats for this server since …`.
- Card with a segmented control: `Today | 7 days | 30 days | 90 days` (active segment purple), a `Compare with previous period` checkbox, and `Export CSV`; premium-only segments carry a gem icon. Under it, two muted explanation lines (bots excluded; timezone).
- Then a 4-column grid of stat cards: label + `?` icon on top, a 30px bold number, one muted sub-line (`3 online`). Cards are `#171821`, radius 5px, 28px padding.

### Modules (`/modules`)
- H1 `Modules` 26px/600, then a full-width search input (`Search`).
- A 3-column grid of module cards: title 18px/600 + `New!` badge + optional gem, and a green `+` / toggle at the top right; a muted 16px description of 2–3 lines; then a small `⚙ SETTINGS` button (dark, 36px, uppercase 12px letter-spacing 1px). Card height is uniform per row; the button sits at the bottom of the card.
- Module cards are ordered by group: Moderation first, then Utility/Engagement, then social feeds.

### Module page (e.g. `/modules/automod`, `/modules/moderation`)
- Breadcrumb row with the module toggle on the right.
- Sub-tab row where the module has sections (`Settings | Autopunish | Appeals` for Moderation; `Create Rule` + `Manage Default Settings` buttons for Automod).
- Cards: settings card with a 3-column grid of uppercase checkbox labels (12px, 1.5px letter-spacing, `#8793AA`, 40px tall rows), then two-column cards (`MODERATION LOG CHANNEL`, `MODERATOR ROLES`) each with a muted description line and a select.
- Automod: `Search rules` input, then the empty state `There are no rules.` in plain muted text.

### Logs (`/logs`)
- Sub-tab row: `Dashboard | Warnings | Moderation | Automod | Commands` (active purple).
- H2 `Dashboard Logs` 26px/600.
- Table: header `Time | User ID | Username | Action` on `#2A2B38`, rows plain, 12px 16px cells, first column date format `Fri, Dec 18, 2026 1:29 PM`, username as `@tag`, action as a sentence.

### Tickets (`/modules/tickets`)
- Breadcrumb + toggle, then a two-column split: a narrow left rail with a `+ CREATE PANEL` button and the list of existing panels, and a wide right card `NEW TICKET PANEL` with a one-line muted intro, an inner darker card (`#141520`, radius 6px, 24px padding) holding a 22px heading, a muted paragraph, and three equal numbered steps in their own `#171821` boxes; then the form fields below.

### Welcome (`/modules/welcome`)
- Two cards side by side: `MESSAGE TYPE` (four radio options in a 2×2 grid, one marked `PREMIUM`) and `CHANNEL OPTIONS` (a labelled select `Welcome Channel` with placeholder `Select Channel`, plus a checkbox `Send welcome message in a DM`).
- Then a `VARIABLES` card listing the placeholders.

### Account settings (`/account/settings`)
- A different, centred shell: top bar with burger, centred wordmark, avatar on the right; a narrow left rail (Welcome, Arcade, Battle Pass, Settings, Premium, then the server list with icons); content card `Account Settings` (40px heading), muted sub-line, section heading `Invoice Address`, then a 3-column form grid (`First Name`, `Last Name`, `Business Name`, `Street Address`, `Street Address Line 2`, `City`, `State/Region`, `Postal Code`, `Country`).

## Mobile (390×844)

- Top bar: burger at the left, wordmark centred, avatar at the right, 64px tall, background `#12131A`.
- Sidebar becomes an off-canvas drawer behind the burger.
- Content: guild header (icon 48px + name 22px) then the cards stacked full width with 16px side margins.
- The `SERVER INFO` card switches from a 3-column grid to label/value rows, value right-aligned.
- Buttons go full width inside their card (`View Server Stats`).

## What we do not copy

- Ad slots (ProBot sells those; we leave the space out).
- Premium gem badges and "Battle Pass"/"Arcade" (no paid tier in Onyx Core).
- The "New!" badge only where a page is genuinely new.
- Their copy. Our wording stays Onyx Core's, in AR and EN, and the guild name stays Mohamed's.
