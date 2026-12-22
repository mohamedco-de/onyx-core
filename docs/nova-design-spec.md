# Nova-school dashboard spec (measured from novax.gg, Dec 22 2026)

Reference studied from public pages only (dashboard itself is behind Discord login; never signed in).
Sources: novax.gg home hero, dashboard preview section, feature sections; screenshots in
/downloads/cloud-browser-20261222-2003*.png and -2012*.png.

## Frame
- App shell: fixed left sidebar 248px, content column max ~1180px, page padding 32px, gap 24px.
- Sidebar groups are labelled with tiny caps ("Messaging & Embeds", "Core Features"); each group
  has a chevron collapse. Items are 36-38px tall, icon 18px, label 14px, 10px gap icon->text.
- Active item = accent-tinted pill (accent at 12-14% opacity) with accent text, no border.
- Some items carry a "NEW" badge (accent pill, 10px, uppercase) or a status dot on the right
  (green = on, gray = off) so the sidebar doubles as a state board.
- Sidebar top: server switcher card (avatar 32, name 14 bold, "1,204 members" 12 muted, swap icon).
  Sidebar bottom: user chip with avatar, name, role and a sign-out icon button.
- Top bar: 64px, breadcrumb above title in 12px muted, title 20-22px 600, right side: language
  select, account, primary button. Sticky, background = page bg with blur, 1px bottom border.

## Surfaces and colour
- Page background near-black with a very subtle blue-violet wash: #08080d -> #0b0b13.
- Cards: #101018 at ~70% opacity over the wash, 1px border rgba(255,255,255,0.06), radius 16px,
  padding 20-24px, no drop shadows (depth comes from border + background, not blur).
- Inner panels (previews inside cards): #0c0c13 with 1px rgba(255,255,255,0.05), radius 12px.
- Accent: one saturated hue only (Nova purple #7c3aed; Ours = Onyx blue from config.brand.color).
  Accent used for: active nav pill, primary button, link text, progress fill, sparkline stroke.
- Text: primary #f4f4f7, secondary #9a9aa8, tertiary #6b6b7a. Never pure white on body copy.
- Success #34d399, danger #ef4444, warn #fbbf24 (already in cards.ts).

## Dashboard home rhythm (top to bottom)
1. Row of 4 stat cards: label 12px muted caps, big number 28px 700, delta chip (green/red, 11px,
   arrow + "18.75% vs last 24h"), and a 40px-tall sparkline sitting on the card floor edge to edge.
2. Plugin/feature grid: 3 columns desktop, 2 tablet, 1 mobile. Each card = 40px icon tile,
   title 15px 600, description 13px muted 2 lines max, footer link "Explore >" in muted accent,
   optional pin icon top-right.
3. Feature sections below: alternating two-column blocks, each with title 22px, subtitle 14px muted,
   and a live-looking mock (Discord message preview, welcome image, ticket card) inside a dark panel.

## Motion
- Hover: card border lightens to rgba(255,255,255,0.12) and translateY(-2px), 160ms ease-out.
- Nav hover: background rgba(255,255,255,0.04), 120ms.
- Numbers count up once on mount (already implemented with data-count).
- No bouncy springs, no 3D tilt on the dashboard (that lives on the marketing site only).

## Ours (Onyx Core) rules on top
- Accent = config.brand.color (his blue). No purple anywhere.
- Arabic: sidebar mirrors (dir=rtl), labels stay short, numbers keep Latin digits.
- Keep our components: sys-row, sys-field, input, toggle, data-skey bindings, save bar.
- Page order for the systems area: Overview, Moderation, Levels/Economy, Welcome & Goodbye,
  Reaction Roles, Tickets, Giveaways, Voice, Music, AI, Auto-line, Utilities, Settings.
