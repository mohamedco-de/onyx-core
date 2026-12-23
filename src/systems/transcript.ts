import fs from 'node:fs';
import path from 'node:path';
import type { Guild, TextChannel } from 'discord.js';
import config from '../config';
import { scoped } from '../logger';

/* HTML transcripts: a self-contained page per ticket, in the Onyx colours, RTL
   and readable on a phone. It is written under data/transcripts and served only
   to signed-in members of the same server. */

const log = scoped('transcript');

const esc = (value: string): string =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export interface TranscriptMeta {
  id: string;
  subject: string;
  userTag: string;
  guildName: string;
  claimedByTag?: string | null;
  createdAt: string;
  closedAt: string;
  closedByTag?: string | null;
}

interface EmbedField {
  name: string;
  value: string;
  inline: boolean;
}

interface EmbedView {
  title: string;
  description: string;
  color: string;
  fields: EmbedField[];
  footer: string;
  thumbnail: string | null;
  image: string | null;
}

interface Line {
  author: string;
  avatar: string | null;
  bot: boolean;
  at: string;
  text: string;
  files: Array<{ url: string; name: string; image: boolean }>;
  embeds: EmbedView[];
  components: string[];
}

export function transcriptFileName(meta: TranscriptMeta): string {
  const date = (meta.closedAt || meta.createdAt).slice(0, 10);
  return `${meta.id}-${date}.html`;
}

export function renderTranscript(meta: TranscriptMeta, lines: Line[]): string {
  const stamp = (iso: string): string => {
    const d = new Date(iso);
    const pad = (n: number): string => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const body = lines
    .map(
      (line) => `
      <article class="msg${line.bot ? ' bot' : ''}">
        <div class="av">${line.avatar ? `<img src="${esc(line.avatar)}" alt="">` : esc(line.author.slice(0, 2))}</div>
        <div class="bubble">
          <header><b>${esc(line.author)}</b>${line.bot ? '<span class="tag">بوت</span>' : ''}<time dir="ltr">${esc(stamp(line.at))}</time></header>
          ${line.text ? `<p>${esc(line.text).replace(/\n/g, '<br>')}</p>` : ''}
          ${(line.embeds ?? [])
            .map(
              (embed) => `
          <div class="embed" style="border-inline-start-color:${esc(embed.color || '#3b82f6')}">
            ${embed.title ? `<h3>${esc(embed.title)}</h3>` : ''}
            ${embed.description ? `<p>${esc(embed.description).replace(/\n/g, '<br>')}</p>` : ''}
            ${embed.thumbnail ? `<img class="thumb" src="${esc(embed.thumbnail)}" alt="">` : ''}
            ${embed.fields.length ? `<div class="fields">${embed.fields.map((f) => `<div class="field"><b>${esc(f.name)}</b><span>${esc(f.value).replace(/\n/g, '<br>')}</span></div>`).join('')}</div>` : ''}
            ${embed.image ? `<img class="embimg" src="${esc(embed.image)}" alt="">` : ''}
            ${embed.footer ? `<footer>${esc(embed.footer)}</footer>` : ''}
          </div>`,
            )
            .join('')}
          ${line.components && line.components.length ? `<div class="comps">${line.components.map((c) => `<span class="comp">${esc(c)}</span>`).join('')}</div>` : ''}
          ${line.files
            .map((file) =>
              file.image
                ? `<a class="img" href="${esc(file.url)}" target="_blank" rel="noreferrer"><img src="${esc(file.url)}" alt="${esc(file.name)}"></a>`
                : `<a class="file" href="${esc(file.url)}" target="_blank" rel="noreferrer">${esc(file.name)}</a>`,
            )
            .join('')}
        </div>
      </article>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(meta.id)} · ${esc(meta.subject)}</title>
<style>
  :root { --bg:#0b1220; --card:#111a2b; --line:rgba(148,163,184,.16); --text:#e8eef9; --muted:#94a3b8; --blue:#3b82f6; }
  * { box-sizing:border-box; }
  body { margin:0; background:radial-gradient(1200px 600px at 80% -10%, #12224a 0%, var(--bg) 60%); color:var(--text); font-family:'Segoe UI', Tahoma, system-ui, sans-serif; }
  .wrap { max-width:900px; margin:0 auto; padding:24px 16px 60px; }
  .head { background:linear-gradient(135deg, rgba(37,99,235,.22), rgba(17,26,43,.9)); border:1px solid var(--line); border-radius:18px; padding:18px 20px; display:flex; gap:16px; align-items:center; }
  .logo { width:46px; height:46px; border-radius:14px; background:linear-gradient(135deg,#2563eb,#3b82f6); display:grid; place-items:center; font-weight:800; }
  .head h1 { margin:0; font-size:18px; }
  .head p { margin:4px 0 0; color:var(--muted); font-size:12.5px; }
  .facts { display:flex; flex-wrap:wrap; gap:8px; margin:14px 0 22px; }
  .fact { border:1px solid var(--line); background:rgba(148,163,184,.05); border-radius:10px; padding:7px 11px; font-size:12px; color:var(--muted); }
  .fact b { color:var(--text); font-weight:600; }
  .msg { display:flex; gap:10px; margin-bottom:12px; }
  .msg.bot .bubble { border-color:rgba(59,130,246,.35); background:rgba(37,99,235,.08); }
  .av { width:38px; height:38px; border-radius:50%; background:#1b2740; display:grid; place-items:center; overflow:hidden; flex:0 0 38px; font-size:13px; color:var(--muted); }
  .av img { width:100%; height:100%; object-fit:cover; }
  .bubble { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:10px 14px; flex:1; min-width:0; }
  .bubble header { display:flex; align-items:center; gap:8px; font-size:12.5px; }
  .bubble header b { font-size:13px; }
  .bubble time { color:var(--muted); font-size:11px; margin-inline-start:auto; }
  .tag { font-size:10px; padding:1px 6px; border-radius:6px; background:rgba(59,130,246,.2); color:#93c5fd; }
  .bubble p { margin:6px 0 0; font-size:14px; line-height:1.7; word-wrap:break-word; }
  .embed { border:1px solid var(--line); border-inline-start:3px solid #3b82f6; border-radius:10px; padding:10px 12px; margin-top:8px; background:rgba(148,163,184,.05); }
  .embed h3 { margin:0 0 4px; font-size:14px; }
  .embed p { margin:4px 0; font-size:13.5px; }
  .embed .fields { display:flex; flex-wrap:wrap; gap:10px; margin-top:6px; }
  .embed .field { min-width:140px; flex:1 1 40%; font-size:12.5px; }
  .embed .field b { display:block; color:#cbd5e1; margin-bottom:2px; font-size:12px; }
  .embed footer { margin-top:6px; color:var(--muted); font-size:11px; }
  .embed .thumb { max-width:72px; border-radius:8px; float:inline-start; margin-inline-end:10px; }
  .embed .embimg { max-width:280px; border-radius:10px; margin-top:8px; display:block; }
  .comps { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
  .comp { font-size:11.5px; padding:4px 9px; border-radius:8px; border:1px solid var(--line); background:rgba(148,163,184,.08); color:#cbd5e1; }
  .img img { max-width:260px; border-radius:10px; margin-top:8px; display:block; }
  .file { display:inline-block; margin-top:8px; font-size:12px; color:#93c5fd; }
  .foot { margin-top:26px; text-align:center; color:var(--muted); font-size:11.5px; }
  @media (max-width:560px) { .wrap { padding:16px 12px 48px; } .head { padding:14px; } .bubble p { font-size:13.5px; } .img img { max-width:100%; } }
</style>
</head>
<body>
<div class="wrap">
  <div class="head">
    <div class="logo">O</div>
    <div>
      <h1>${esc(meta.id)} · ${esc(meta.subject)}</h1>
      <p>${esc(meta.guildName)} · نسخة التذكرة</p>
    </div>
  </div>
  <div class="facts">
    <span class="fact">صاحب التذكرة: <b>${esc(meta.userTag)}</b></span>
    <span class="fact">فُتحت: <b dir="ltr">${esc(stamp(meta.createdAt))}</b></span>
    <span class="fact">اتقفلت: <b dir="ltr">${esc(stamp(meta.closedAt))}</b></span>
    ${meta.claimedByTag ? `<span class="fact">استلمها: <b>${esc(meta.claimedByTag)}</b></span>` : ''}
    ${meta.closedByTag ? `<span class="fact">قفلها: <b>${esc(meta.closedByTag)}</b></span>` : ''}
    <span class="fact">الرسائل: <b>${lines.length}</b></span>
  </div>
  ${body || '<p style="color:#94a3b8">مفيش رسائل في التذكرة.</p>'}
  <div class="foot">Onyx Core · ${esc(meta.id)}</div>
</div>
</body>
</html>`;
}

/** Collects a channel's messages into transcript lines. */
export async function collectLines(channel: TextChannel): Promise<Line[]> {
  const collected: Line[] = [];
  let before: string | undefined;
  for (let page = 0; page < 5; page += 1) {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) }).catch(() => null);
    if (!batch || !batch.size) break;
    const sorted = [...batch.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    for (const message of sorted) {
      collected.push({
        author: message.author.tag,
        avatar: message.author.displayAvatarURL({ size: 64 }),
        bot: message.author.bot,
        at: new Date(message.createdTimestamp).toISOString(),
        text: message.content,
        files: [...message.attachments.values()].map((file) => ({
          url: file.url,
          name: file.name,
          image: Boolean(file.contentType?.startsWith('image/')),
        })),
        embeds: message.embeds.map((embed) => ({
          title: embed.title ?? '',
          description: embed.description ?? '',
          color: embed.color ? `#${embed.color.toString(16).padStart(6, '0')}` : '#3b82f6',
          fields: (embed.fields ?? []).map((field) => ({ name: field.name, value: field.value, inline: Boolean(field.inline) })),
          footer: embed.footer?.text ?? '',
          thumbnail: embed.thumbnail?.url ?? null,
          image: embed.image?.url ?? null,
        })),
        components: message.components
          .map((row) => {
            const anyRow = row as unknown as { components?: Array<{ label?: string; placeholder?: string; options?: Array<{ label: string }> }> };
            return (anyRow.components ?? [])
              .map((part) => part.label ?? part.placeholder ?? (part.options ?? []).map((option) => option.label).join(' / '))
              .filter(Boolean)
              .join(' · ');
          })
          .filter(Boolean),
      });
    }
    before = sorted[0]?.id;
    if (batch.size < 100) break;
  }
  return collected;
}

export function writeTranscript(meta: TranscriptMeta, html: string): { file: string; path: string } {
  const dir = path.join(config.dataDir, 'transcripts');
  fs.mkdirSync(dir, { recursive: true });
  const file = transcriptFileName(meta);
  const target = path.join(dir, file);
  fs.writeFileSync(target, html);
  log.info(`transcript written: ${file}`);
  return { file, path: target };
}
