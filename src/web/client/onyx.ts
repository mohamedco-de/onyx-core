const match = location.pathname.match(/\/app\/(\d{5,25})/);
const guildId: string | null = match?.[1] ?? null;

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T | null =>
  root.querySelector<T>(selector);

const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] =>
  Array.from(root.querySelectorAll<T>(selector));

const STR = ((window as unknown as { ONYX_STR?: Record<string, string> }).ONYX_STR ?? {}) as Record<string, string>;

/** Translate a dashboard string; falls back to the English source. */
function cs(key: string, ...vars: Array<string | number>): string {
  const template = STR[key] ?? key;
  return template.replace(/\{(\d+)\}/g, (_m, i: string) => String(vars[Number(i)] ?? ''));
}

let toastTimer: number | undefined;

function toast(message: string, isError = false): void {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.classList.toggle('error', isError);
  el.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 3200);
}

async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  let data: unknown = {};
  try {
    data = await res.json();
  } catch {
    data = {};
  }
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function countUp(el: HTMLElement): void {
  const target = Number(el.dataset.count ?? 0);
  if (!target) {
    el.textContent = '0';
    return;
  }
  const start = performance.now();
  const frame = (now: number): void => {
    const t = Math.min(1, (now - start) / 900);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = Math.round(target * eased).toLocaleString('en-US');
    if (t < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

$$('[data-count]').forEach((el, index) => window.setTimeout(() => countUp(el), 90 * index));

const sidebar = $('#sidebar');
const backdrop = $('#navBackdrop');
$('#menuBtn')?.addEventListener('click', () => {
  sidebar?.classList.toggle('open');
  backdrop?.classList.toggle('open');
});
backdrop?.addEventListener('click', () => {
  sidebar?.classList.remove('open');
  backdrop.classList.remove('open');
});

type Patch = Record<string, unknown>;

function setPath(target: Patch, path: string, value: unknown): void {
  const parts = path.split('.');
  let node: Patch = target;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i] as string;
    if (typeof node[key] !== 'object' || node[key] === null) node[key] = {};
    node = node[key] as Patch;
  }
  node[parts[parts.length - 1] as string] = value;
}

function collectPatch(scope: Element): Patch {
  const patch: Patch = {};
  $$<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-key],[data-skey]', scope).forEach((input) => {
    const type = input.dataset.type ?? 'string';
    const raw = input instanceof HTMLInputElement && input.type === 'checkbox'
      ? (input.checked ? 'true' : 'false')
      : input instanceof HTMLSelectElement && input.multiple
        ? [...input.selectedOptions].map((option) => option.value).join(',')
        : input.value;
    let value: unknown = raw;
    if (type === 'number') value = Number(raw);
    else if (type === 'ms') value = Number(raw) * 1000;
    else if (type === 'bool') value = raw === 'true';
    else if (type === 'null-empty') value = raw === '' ? null : raw;
    else if (type === 'list') value = raw.split(',').map((item) => item.trim()).filter(Boolean);
    else if (type === 'lines') value = raw.split(/[\n,]+/).map((item) => item.trim()).filter(Boolean);
    setPath(patch, (input.dataset.key ?? input.dataset.skey) as string, value);
  });
  return patch;
}

$$('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (!guildId) return;
    (btn as HTMLButtonElement).disabled = true;
    try {
      await api(`/api/guilds/${guildId}/modules`, {
        method: 'POST',
        body: { preset: (btn as HTMLElement).dataset.preset },
      });
      location.reload();
    } catch (err) {
      toast((err as Error).message, true);
      (btn as HTMLButtonElement).disabled = false;
    }
  });
});

$$('[data-module-toggle]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (!guildId) return;
    const next = btn.getAttribute('aria-checked') !== 'true';
    btn.setAttribute('aria-checked', String(next));
    (btn as HTMLButtonElement).disabled = true;
    try {
      await api(`/api/guilds/${guildId}/modules`, {
        method: 'POST',
        body: { key: (btn as HTMLElement).dataset.moduleToggle, enabled: next },
      });
      toast(next ? cs('client.armed', btn.getAttribute('aria-label') ?? 'Module') : cs('client.disarmed', btn.getAttribute('aria-label') ?? 'Module'));
      const row = btn.closest('.mod-row');
      if (row) {
        row.classList.toggle('off', !next);
        const tag = $('.title .tag', row);
        if (tag) {
          tag.textContent = next ? 'ARMED' : 'OFF';
          tag.className = `tag ${next ? '' : 'off'}`;
        }
      }
    } catch (err) {
      btn.setAttribute('aria-checked', String(!next));
      toast((err as Error).message, true);
    } finally {
      (btn as HTMLButtonElement).disabled = false;
    }
  });
});

$$('[data-module-save]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const card = btn.closest('[data-module-card]');
    if (!card || !guildId) return;
    (btn as HTMLButtonElement).disabled = true;
    try {
      await api(`/api/guilds/${guildId}/modules`, {
        method: 'POST',
        body: { key: (btn as HTMLElement).dataset.moduleSave, patch: collectPatch(card) },
      });
      toast(cs('client.thresholds-saved'));
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      (btn as HTMLButtonElement).disabled = false;
    }
  });
});

/* A switch on a module card is the setting itself: flipping it saves straight
   away, and a failed save puts the switch back where it was. */
$$<HTMLInputElement>('[data-module-card] input.pb-switch').forEach((input) => {
  input.addEventListener('change', async () => {
    const card = input.closest('[data-module-card]') as HTMLElement | null;
    if (!card || !guildId) return;
    const wanted = input.checked;
    input.disabled = true;
    try {
      await api(`/api/guilds/${guildId}/modules`, {
        method: 'POST',
        body: { key: card.dataset.moduleCard, patch: collectPatch(card) },
      });
      toast(cs('client.saved'));
    } catch (err) {
      input.checked = !wanted;
      toast((err as Error).message, true);
    } finally {
      input.disabled = false;
    }
  });
});

$$('[data-filter-toggle]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (!guildId) return;
    const next = btn.getAttribute('aria-checked') !== 'true';
    btn.setAttribute('aria-checked', String(next));
    (btn as HTMLButtonElement).disabled = true;
    try {
      await api(`/api/guilds/${guildId}/modules`, {
        method: 'POST',
        body: {
          key: 'automod',
          patch: { filters: { [(btn as HTMLElement).dataset.filterToggle as string]: { enabled: next } } },
        },
      });
      toast(`Filter ${next ? 'enabled' : 'disabled'}`);
    } catch (err) {
      btn.setAttribute('aria-checked', String(!next));
      toast((err as Error).message, true);
    } finally {
      (btn as HTMLButtonElement).disabled = false;
    }
  });
});

$$('[data-automod-save]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const card = btn.closest('[data-automod-card]');
    if (!card || !guildId) return;
    (btn as HTMLButtonElement).disabled = true;
    try {
      await api(`/api/guilds/${guildId}/modules`, {
        method: 'POST',
        body: { key: 'automod', patch: collectPatch(card) },
      });
      toast(cs('client.automod-saved'));
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      (btn as HTMLButtonElement).disabled = false;
    }
  });
});

$('#automodNative')?.addEventListener('click', async (event) => {
  const btn = event.currentTarget as HTMLButtonElement;
  if (!guildId) return;
  btn.disabled = true;
  try {
    const data = await api<{ ok: boolean; created?: string[]; updated?: string[]; error?: string }>(
      `/api/guilds/${guildId}/automod/native`,
      { method: 'POST' },
    );
    if (data.ok) toast(`Synced: ${data.created?.length ?? 0} created, ${data.updated?.length ?? 0} updated`);
    else toast(data.error ?? cs('client.nothing-pushed'), true);
  } catch (err) {
    toast((err as Error).message, true);
  } finally {
    btn.disabled = false;
  }
});

$('#wlAdd')?.addEventListener('click', async () => {
  if (!guildId) return;
  const userId = ($('#wlUser') as HTMLInputElement | null)?.value.trim() ?? '';
  const note = ($('#wlNote') as HTMLInputElement | null)?.value.trim() ?? '';
  try {
    await api(`/api/guilds/${guildId}/whitelist`, { method: 'POST', body: { userId, note } });
    toast(cs('client.whitelisted'));
    window.setTimeout(() => location.reload(), 500);
  } catch (err) {
    toast((err as Error).message, true);
  }
});

$$('[data-whitelist-remove]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (!guildId) return;
    try {
      await api(`/api/guilds/${guildId}/whitelist/${(btn as HTMLElement).dataset.whitelistRemove}`, { method: 'DELETE' });
      btn.closest('tr')?.remove();
      toast(cs('client.whitelist-removed'));
    } catch (err) {
      toast((err as Error).message, true);
    }
  });
});

$('[data-lockdown]')?.addEventListener('click', async (event) => {
  const btn = event.currentTarget as HTMLButtonElement;
  if (!guildId) return;
  const on = btn.dataset.lockdown === 'on';
  btn.disabled = true;
  try {
    await api(`/api/guilds/${guildId}/lockdown`, { method: 'POST', body: { on } });
    toast(on ? cs('client.lockdown-on') : cs('client.lockdown-off'));
    window.setTimeout(() => location.reload(), 600);
  } catch (err) {
    toast((err as Error).message, true);
    btn.disabled = false;
  }
});

// settings tabs: one panel at a time, hash-addressable.
// The display is set inline as well as by class: on a phone some stylesheet
// rules (or an older cached one) can keep .pb-panel hidden even when it is the
// active tab, which shows up as a tab bar with an empty page under it.
const showPanel = (name: string): void => {
  document.querySelectorAll<HTMLElement>('[data-pb-tab]').forEach((b) => b.classList.toggle('on', b.dataset.pbTab === name));
  document.querySelectorAll<HTMLElement>('[data-pb-panel]').forEach((panel) => {
    const active = panel.dataset.pbPanel === name;
    panel.classList.toggle('on', active);
    panel.style.display = active ? 'block' : 'none';
  });
};
document.querySelectorAll<HTMLElement>('[data-pb-tab]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const name = btn.dataset.pbTab as string;
    showPanel(name);
    history.replaceState(null, '', '#' + name);
  });
});
(() => {
  const hash = location.hash.replace('#', '');
  const start = document.querySelector<HTMLElement>(`[data-pb-tab="${hash}"]`) ?? document.querySelector<HTMLElement>('[data-pb-tab]');
  start?.click();
})();

$$('[data-settings-save]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const card = btn.closest('[data-settings-card]');
    if (!card || !guildId) return;
    (btn as HTMLButtonElement).disabled = true;
    try {
      await api(`/api/guilds/${guildId}/settings`, { method: 'POST', body: collectPatch(card) });
      toast(cs('client.settings-saved'));
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      (btn as HTMLButtonElement).disabled = false;
    }
  });
});

$('#setSave')?.addEventListener('click', async () => {
  if (!guildId) return;
  try {
    await api(`/api/guilds/${guildId}/settings`, {
      method: 'POST',
      body: {
        logChannelId: ($('#setLog') as HTMLInputElement).value.trim(),
        punishmentDefault: ($('#setPunishment') as HTMLSelectElement).value,
        escalate: ($('#setEscalate') as HTMLSelectElement).value === 'true',
        locale: ($('#setLocale') as HTMLSelectElement).value,
      },
    });
    toast(cs('client.settings-saved'));
  } catch (err) {
    toast((err as Error).message, true);
  }
});

$('#setReset')?.addEventListener('click', async () => {
  if (!guildId) return;
  try {
    await api(`/api/guilds/${guildId}/reset`, { method: 'POST' });
    toast(cs('client.defaults-restored'));
    window.setTimeout(() => location.reload(), 500);
  } catch (err) {
    toast((err as Error).message, true);
  }
});

$('#setDisarm')?.addEventListener('click', async () => {
  if (!guildId) return;
  try {
    await api(`/api/guilds/${guildId}/reset`, { method: 'POST', body: { disarm: true } });
    toast(cs('client.all-disarmed'));
    window.setTimeout(() => location.reload(), 500);
  } catch (err) {
    toast((err as Error).message, true);
  }
});

interface CasePayload {
  id: string;
  title: string;
  titleKey?: string;
  titleVars?: Array<string | number>;
  detailKey?: string;
  detailVars?: Array<string | number>;
  module: string;
  severity: string;
  status: string;
  action: string;
  detail: string;
  actorId: string | null;
  actorTag: string | null;
  targetId: string | null;
  targetTag: string | null;
  dryRun: boolean;
  createdAt: string;
  evidence: Array<{ label: string; value: string }>;
}

const drawer = $('#caseDrawer');
const caseBackdrop = $('#caseBackdrop');

function closeCase(): void {
  drawer?.classList.remove('open');
  caseBackdrop?.classList.remove('open');
  drawer?.setAttribute('aria-hidden', 'true');
}

function openCase(record: CasePayload): void {
  if (!drawer) return;
  const title = $('#caseTitle');
  const sub = $('#caseSub');
  const body = $('#caseBody');
  if (title) title.textContent = record.titleKey ? cs(record.titleKey, ...(record.titleVars ?? [])) : record.title;
  if (sub) sub.textContent = `${record.id} · ${record.module} · ${new Date(record.createdAt).toLocaleString('en-GB')}`;
  if (!body) return;

  const evidence = record.evidence
    .map(
      (item) =>
        `<div class="item" style="display:flex;justify-content:space-between;font-size:12px;gap:12px"><span style="color:var(--muted)">${STR['field.' + item.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')] ?? item.label}</span><b style="font-family:'JetBrains Mono',monospace;font-size:11.5px;text-align:right">${String(item.value).replace(/</g, '&lt;')}</b></div>`,
    )
    .join('');

  body.innerHTML = `
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <span class="tag ${record.severity}">${record.severity.toUpperCase()}</span>
      <span class="tag ${record.status === 'open' ? 'medium' : 'ok'}">${record.status.toUpperCase()}</span>
      ${record.dryRun ? `<span class="tag low">${cs('cases.dry')}</span>` : ''}
      <span class="tag off">${record.action}</span>
    </div>
    <div style="font-size:12.5px;color:var(--text-dim);line-height:1.7">${record.detailKey ? cs(record.detailKey, ...(record.detailVars ?? [])) : record.detail}</div>
    <div class="card" style="box-shadow:none"><div class="card-body" style="display:flex;flex-direction:column;gap:10px">
      <div class="item" style="display:flex;justify-content:space-between;font-size:12px"><span style="color:var(--muted)">${cs('bot.field.actor')}</span><b class="mono">${record.actorTag ?? record.actorId ?? '—'}</b></div>
      <div class="item" style="display:flex;justify-content:space-between;font-size:12px"><span style="color:var(--muted)">${cs('bot.field.target')}</span><b class="mono">${record.targetTag ?? record.targetId ?? '—'}</b></div>
      ${evidence}
    </div></div>
    ${record.status === 'open' ? `<button class="btn primary" id="caseResolve" style="justify-content:center">${cs('cases.mark-resolved')}</button>` : `<div class="empty">${cs('cases.closed')}</div>`}
  `;

  drawer.classList.add('open');
  caseBackdrop?.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');

  $('#caseResolve')?.addEventListener('click', async () => {
    try {
      await api(`/api/cases/${record.id}/resolve`, { method: 'POST' });
      toast(cs('client.case-resolved'));
      closeCase();
      window.setTimeout(() => location.reload(), 500);
    } catch (err) {
      toast((err as Error).message, true);
    }
  });
}

$$('[data-open-case]').forEach((row) => {
  row.addEventListener('click', () => {
    try {
      openCase(JSON.parse((row as HTMLElement).dataset.case as string) as CasePayload);
    } catch {
      toast(cs('client.case-read-failed'), true);
    }
  });
});

$('#caseClose')?.addEventListener('click', closeCase);
caseBackdrop?.addEventListener('click', closeCase);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeCase();
});

interface Verdict {
  caseId: string | null;
  module: string;
  action: string;
  severity: string;
  title: string;
  detail: string;
}

$$('[data-run-scenario]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const status = $('#labStatus');
    const results = $('#labResults');
    if (!guildId || !results) return;
    if (status) status.textContent = cs('client.running');
    (btn as HTMLButtonElement).disabled = true;
    try {
      const data = await api<{ steps: number; verdicts: Verdict[]; label: string }>(
        `/api/guilds/${guildId}/simulate`,
        { method: 'POST', body: { scenario: (btn as HTMLElement).dataset.runScenario } },
      );
      if (status) status.textContent = `${data.steps} events · ${data.verdicts.length} verdict(s)`;
      results.innerHTML = data.verdicts.length
        ? data.verdicts
            .map(
              (verdict) => `
          <div class="feed-item ${verdict.severity === 'critical' ? 'critical' : 'warn'}">
            <span class="dot"></span>
            <span class="msg">
              <b>${verdict.title}</b>
              <span class="tag ${verdict.severity === 'critical' ? 'critical' : verdict.severity}">${verdict.module}</span>
              <span class="tag off">${verdict.action}</span>
              <div style="margin-top:4px;color:var(--muted)">${verdict.detail}</div>
            </span>
            <span class="time">${verdict.severity}</span>
          </div>`,
            )
            .join('')
        : '<div class="empty">The engine took no action. Check that the module is armed and the thresholds are reachable.</div>';
      const recent = document.getElementById('labRecent');
      if (recent) {
        document.getElementById('labEmpty')?.remove();
        const rows = data.verdicts
          .filter((verdict) => verdict.caseId)
          .map(
            (verdict) =>
              `<tr><td class="mono">${verdict.caseId}</td><td>${verdict.title}</td><td><span class="tag off">${verdict.module}</span></td><td>${verdict.action}</td><td style="color:var(--muted)">just now</td></tr>`,
          )
          .join('');
        recent.insertAdjacentHTML('afterbegin', rows);
      }
      toast(`Dry run complete: ${data.label}`);
    } catch (err) {
      if (status) status.textContent = cs('client.failed');
      toast((err as Error).message, true);
    } finally {
      (btn as HTMLButtonElement).disabled = false;
    }
  });
});

$$('[data-admin-toggle]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const next = btn.getAttribute('aria-checked') !== 'true';
    btn.setAttribute('aria-checked', String(next));
    (btn as HTMLButtonElement).disabled = true;
    try {
      await api(`/api/admin/guilds/${(btn as HTMLElement).dataset.adminToggle}/enabled`, {
        method: 'POST',
        body: { enabled: next },
      });
      toast(next ? cs('client.protection-on') : cs('client.protection-off'));
    } catch (err) {
      btn.setAttribute('aria-checked', String(!next));
      toast((err as Error).message, true);
    } finally {
      (btn as HTMLButtonElement).disabled = false;
    }
  });
});

const feed = $('#feed');
if (feed?.dataset.stream) {
  const source = new EventSource(feed.dataset.stream);
  source.addEventListener('activity', (event) => {
    try {
      const item = JSON.parse((event as MessageEvent<string>).data) as { level?: string; message: string };
      const node = document.createElement('div');
      node.className = `feed-item ${item.level ?? 'info'}`;
      node.innerHTML = '<span class="dot"></span><span class="msg"></span><span class="time">just now</span>';
      const msg = node.querySelector('.msg');
      if (msg) msg.textContent = item.message;
      feed.prepend(node);
      while (feed.children.length > 40) feed.lastElementChild?.remove();
    } catch {
      /* ignore malformed frames */
    }
  });
}

window.setInterval(() => {
  $$('[data-ts]').forEach((el) => {
    el.textContent = timeAgo(el.dataset.ts as string);
  });
}, 45000);

export {};

// Background mark: slow scroll parallax on the wrapper, drift handled in CSS.
const backdropWrap = $('.backdrop-mark-wrap');
if (backdropWrap && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let ticking = false;
  let target = 0;
  let current = 0;
  const settle = (): void => {
    current += (target - current) * 0.12;
    backdropWrap.style.transform = `translate3d(0, ${current.toFixed(2)}px, 0)`;
    if (Math.abs(target - current) > 0.3) requestAnimationFrame(settle);
    else ticking = false;
  };
  window.addEventListener(
    'scroll',
    () => {
      target = Math.max(-160, Math.min(160, window.scrollY * -0.06));
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(settle);
      }
    },
    { passive: true },
  );
}

// Hero date line only. The clock was removed on request.
const heroDate = $('#heroDate');
if (heroDate) {
  heroDate.textContent = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

export {};

/* ------------------------------------------------------------- systems pages */

function cardFor(section: string, near: HTMLElement): HTMLElement | null {
  return ($(`[data-sys-card="${section}"]`) as HTMLElement | null) ?? (near.closest('.card') as HTMLElement | null);
}

$$('[data-sys-save]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (!guildId) return;
    const section = (btn as HTMLElement).dataset.sysSave as string;
    const card = cardFor(section, btn as HTMLElement);
    const saveBtn = btn as HTMLButtonElement;
    saveBtn.disabled = true;
    try {
      await api(`/api/guilds/${guildId}/systems`, { method: 'POST', body: { section, patch: card ? collectPatch(card) : {} } });
      toast(cs('client.saved'));
      window.setTimeout(() => location.reload(), 400);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      saveBtn.disabled = false;
    }
  });
});

$$('[data-sys-action]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (!guildId) return;
    const el = btn as HTMLElement;
    const section = el.dataset.sysAction as string;
    const action = el.dataset.action as string;
    const card = action === 'shop-add' ? (($('[data-sys-card="economy-shop"]') as HTMLElement | null) ?? null) : cardFor(section, el);
    const payload: Record<string, unknown> = { section, action, ...(card ? collectPatch(card) : {}) };
    if (el.dataset.id) payload.id = el.dataset.id;
    const actionBtn = el as HTMLButtonElement;
    actionBtn.disabled = true;
    try {
      await api(`/api/guilds/${guildId}/systems/action`, { method: 'POST', body: payload });
      toast(cs('client.saved'));
      window.setTimeout(() => location.reload(), 400);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      actionBtn.disabled = false;
    }
  });
});

/* Activation by DM: the code goes to Discord, the bot reads the reply, so the
   page only asks for it and then watches the server for the verified flag. */
$$('[data-dm-verify]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const el = btn as HTMLButtonElement;
    const guild = el.dataset.guild ?? guildId;
    if (!guild) return;
    const status = document.querySelector('[data-dm-status]') as HTMLElement | null;
    el.disabled = true;
    try {
      await api(`/api/guilds/${guild}/systems/action`, { method: 'POST', body: { section: 'activation', action: 'dm-code' } });
      if (status) status.textContent = cs('client.dm-sent');
      toast(cs('client.dm-sent'));
      let tries = 0;
      const timer = window.setInterval(async () => {
        tries += 1;
        try {
          const state = await api<{ verified: boolean }>(`/api/guilds/${guild}/activation/me`);
          if (state.verified) {
            window.clearInterval(timer);
            if (status) status.textContent = cs('client.dm-verified');
            window.setTimeout(() => location.reload(), 700);
          }
        } catch {
          /* keep watching until the member answers or the window ends */
        }
        if (tries >= 60) window.clearInterval(timer);
      }, 3000);
    } catch (err) {
      toast((err as Error).message, true);
      el.disabled = false;
    }
  });
});

$$('[data-countdown]').forEach((el) => {
  const ends = new Date((el as HTMLElement).dataset.countdown as string).getTime();
  const tick = (): void => {
    const ms = ends - Date.now();
    if (ms <= 0) {
      el.textContent = cs('client.ended');
      return;
    }
    const mins = Math.floor(ms / 60000);
    const hours = Math.floor(mins / 60);
    el.textContent = hours >= 1 ? `${hours}h ${mins % 60}m` : `${Math.max(1, mins)}m`;
  };
  tick();
  window.setInterval(tick, 30000);
});

/* ---- pickers: emoji grid ---- */
$$<HTMLButtonElement>('[data-emoji-toggle]').forEach((btn) => {
  btn.addEventListener('click', (event) => {
    event.preventDefault();
    const id = btn.dataset.emojiToggle;
    const grid = id ? document.querySelector<HTMLElement>(`[data-emoji-grid="${id}"]`) : null;
    if (!grid) return;
    grid.hidden = !grid.hidden;
    btn.setAttribute('aria-expanded', String(!grid.hidden));
  });
});

$$<HTMLButtonElement>('[data-emoji-target]').forEach((cell) => {
  cell.addEventListener('click', (event) => {
    event.preventDefault();
    const targetId = cell.dataset.emojiTarget;
    const target = targetId ? document.getElementById(targetId) : null;
    if (target instanceof HTMLInputElement) {
      target.value = `<${cell.dataset.emojiAnimated ? 'a' : ''}:${cell.dataset.emojiName}:${cell.dataset.emojiId}>`;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const grid = cell.closest<HTMLElement>('[data-emoji-grid]');
    if (grid) grid.hidden = true;
  });
});

$$<HTMLButtonElement>('[data-emoji-clear]').forEach((cell) => {
  cell.addEventListener('click', (event) => {
    event.preventDefault();
    const targetId = cell.dataset.emojiClear;
    const target = targetId ? document.getElementById(targetId) : null;
    if (target instanceof HTMLInputElement) {
      target.value = '';
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const grid = cell.closest<HTMLElement>('[data-emoji-grid]');
    if (grid) grid.hidden = true;
  });
});

/* ---------------------------------------------------------------- backups */

$$('[data-backup]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    if (!guildId) return;
    const el = btn as HTMLButtonElement;
    const action = el.dataset.backup as string;
    const id = el.dataset.id ?? '';
    const label = ($('#backupLabel') as HTMLInputElement | null)?.value ?? '';
    el.disabled = true;
    try {
      if (action === 'preview') {
        const res = await api<{ preview: { roles: string[]; categories: string[]; channels: string[] } }>(
          `/api/guilds/${guildId}/systems/action`,
          { method: 'POST', body: { section: 'backup', action: 'preview', id } },
        );
        const panel = $(`[data-preview-for="${id}"]`) as HTMLElement | null;
        if (panel) {
          const p = res.preview;
          const total = p.roles.length + p.categories.length + p.channels.length;
          panel.style.display = 'block';
          panel.textContent = total
            ? `${cs('client.backup-would')} ${p.roles.length} ${cs('client.roles')}, ${p.categories.length} ${cs('client.categories')}, ${p.channels.length} ${cs('client.channels')}`
            : cs('client.backup-nothing');
        }
        return;
      }
      if (action === 'restore' && !window.confirm(cs('client.backup-confirm'))) return;
      if (action === 'delete' && !window.confirm(cs('client.backup-delete'))) return;
      await api(`/api/guilds/${guildId}/systems/action`, { method: 'POST', body: { section: 'backup', action, id, label } });
      toast(cs('client.saved'));
      window.setTimeout(() => location.reload(), 500);
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      el.disabled = false;
    }
  });
});
