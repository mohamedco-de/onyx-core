const match = location.pathname.match(/\/app\/(\d{5,25})/);
const guildId: string | null = match?.[1] ?? null;

const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T | null =>
  root.querySelector<T>(selector);

const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T[] =>
  Array.from(root.querySelectorAll<T>(selector));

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
  $$<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[data-key]', scope).forEach((input) => {
    const type = input.dataset.type ?? 'string';
    const raw = input.value;
    let value: unknown = raw;
    if (type === 'number') value = Number(raw);
    else if (type === 'ms') value = Number(raw) * 1000;
    else if (type === 'bool') value = raw === 'true';
    else if (type === 'list') value = raw.split(',').map((item) => item.trim()).filter(Boolean);
    else if (type === 'lines') value = raw.split(/[\n,]+/).map((item) => item.trim()).filter(Boolean);
    setPath(patch, input.dataset.key as string, value);
  });
  return patch;
}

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
      toast(`${btn.getAttribute('aria-label') ?? 'Module'} ${next ? 'armed' : 'disarmed'}`);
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
      toast('Thresholds saved');
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      (btn as HTMLButtonElement).disabled = false;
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
      toast('AutoMod settings saved');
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
    else toast(data.error ?? 'Nothing was pushed to Discord', true);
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
    toast('Account whitelisted');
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
      toast('Removed from the whitelist');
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
    toast(on ? 'Lockdown engaged' : 'Lockdown lifted');
    window.setTimeout(() => location.reload(), 600);
  } catch (err) {
    toast((err as Error).message, true);
    btn.disabled = false;
  }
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
    toast('Settings saved');
  } catch (err) {
    toast((err as Error).message, true);
  }
});

$('#setReset')?.addEventListener('click', async () => {
  if (!guildId) return;
  try {
    await api(`/api/guilds/${guildId}/reset`, { method: 'POST' });
    toast('Defaults restored');
    window.setTimeout(() => location.reload(), 500);
  } catch (err) {
    toast((err as Error).message, true);
  }
});

$('#setDisarm')?.addEventListener('click', async () => {
  if (!guildId) return;
  try {
    await api(`/api/guilds/${guildId}/reset`, { method: 'POST', body: { disarm: true } });
    toast('All modules disarmed');
    window.setTimeout(() => location.reload(), 500);
  } catch (err) {
    toast((err as Error).message, true);
  }
});

interface CasePayload {
  id: string;
  title: string;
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
  if (title) title.textContent = record.title;
  if (sub) sub.textContent = `${record.id} · ${record.module} · ${new Date(record.createdAt).toLocaleString('en-GB')}`;
  if (!body) return;

  const evidence = record.evidence
    .map(
      (item) =>
        `<div class="item" style="display:flex;justify-content:space-between;font-size:12px;gap:12px"><span style="color:var(--muted)">${item.label}</span><b style="font-family:'JetBrains Mono',monospace;font-size:11.5px;text-align:right">${String(item.value).replace(/</g, '&lt;')}</b></div>`,
    )
    .join('');

  body.innerHTML = `
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <span class="tag ${record.severity}">${record.severity.toUpperCase()}</span>
      <span class="tag ${record.status === 'open' ? 'medium' : 'ok'}">${record.status.toUpperCase()}</span>
      ${record.dryRun ? '<span class="tag low">DRY RUN</span>' : ''}
      <span class="tag off">${record.action}</span>
    </div>
    <div style="font-size:12.5px;color:var(--text-dim);line-height:1.7">${record.detail}</div>
    <div class="card" style="box-shadow:none"><div class="card-body" style="display:flex;flex-direction:column;gap:10px">
      <div class="item" style="display:flex;justify-content:space-between;font-size:12px"><span style="color:var(--muted)">Actor</span><b class="mono">${record.actorTag ?? record.actorId ?? '—'}</b></div>
      <div class="item" style="display:flex;justify-content:space-between;font-size:12px"><span style="color:var(--muted)">Target</span><b class="mono">${record.targetTag ?? record.targetId ?? '—'}</b></div>
      ${evidence}
    </div></div>
    ${record.status === 'open' ? '<button class="btn primary" id="caseResolve" style="justify-content:center">Mark resolved</button>' : '<div class="empty">This case is closed.</div>'}
  `;

  drawer.classList.add('open');
  caseBackdrop?.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');

  $('#caseResolve')?.addEventListener('click', async () => {
    try {
      await api(`/api/cases/${record.id}/resolve`, { method: 'POST' });
      toast('Case resolved');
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
      toast('Could not read that case', true);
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
    if (status) status.textContent = 'Running…';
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
      if (status) status.textContent = 'Failed';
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
      toast(next ? 'Protection enabled' : 'Protection disabled');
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

// Hero clock: the live time and date, same as the reference dashboard's panel.
const heroClock = $('#heroClock');
const heroDate = $('#heroDate');
if (heroClock) {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const tick = (): void => {
    const now = new Date();
    heroClock.innerHTML = `${pad(now.getHours())}:${pad(now.getMinutes())}<small>${pad(now.getSeconds())}</small>`;
    if (heroDate) {
      heroDate.textContent = now.toLocaleDateString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      });
    }
  };
  tick();
  window.setInterval(tick, 1000);
}
