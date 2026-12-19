import config from '../config';
import { translator, type Lang } from '../i18n';

/**
 * Discord component embed: a link preview laid out with Components V2 instead
 * of the default unfurl card. Discord's crawler reads this JSON straight out of
 * the page markup, so it has to be server rendered and in the head.
 * https://docs.discord.com/developers/link-previews/component-embeds
 */
export function componentEmbed(lang: Lang, inviteUrl?: string): string {
  const t = translator(lang);
  // the card carries both languages, the page's own first: same shape as the reference card
  const other = translator(lang === 'ar' ? 'en' : 'ar');
  const payload = {
    component: {
      type: 17,
      accent_color: config.brand.color,
      components: [
        {
          type: 10,
          content: `# ${t('og.title')}\n${t('og.description')}\n\n${other('og.description')}`,
        },
        {
          type: 12,
          items: [
            {
              media: { url: `${config.baseUrl}/static/img/og-cover.png` },
              description: t('og.imageAlt'),
            },
          ],
        },
        {
          type: 1,
          components: [
            {
              type: 2,
              style: 5,
              label: t('bot.button.dashboard'),
              url: `${config.baseUrl}/app`,
            },
            ...(inviteUrl
              ? [
                  {
                    type: 2,
                    style: 5,
                    label: t('og.button.invite'),
                    url: inviteUrl,
                  },
                ]
              : []),
            {
              type: 2,
              style: 5,
              label: t('bot.button.site'),
              url: config.baseUrl,
            },
          ],
        },
      ],
    },
  };
  return JSON.stringify(payload);
}
