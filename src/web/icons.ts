const PATHS: Record<string, string> = {
  shield: '<path d="M12 3l7 3v5.5c0 4.2-2.9 7.9-7 9.5-4.1-1.6-7-5.3-7-9.5V6l7-3z"/><path d="M9.2 12.2l2 2 3.6-3.9"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/>',
  nuke: '<path d="M12 3.5c2.6 2.4 4 5.2 4 8.1 0 3.1-1.8 5.6-4 8.9-2.2-3.3-4-5.8-4-8.9 0-2.9 1.4-5.7 4-8.1z"/><path d="M12 11.2v3.4"/>',
  wave: '<path d="M3 9c2.2 0 2.2-2 4.4-2s2.2 2 4.4 2 2.2-2 4.4-2 2.2 2 4.4 2"/><path d="M3 15c2.2 0 2.2-2 4.4-2s2.2 2 4.4 2 2.2-2 4.4-2 2.2 2 4.4 2"/>',
  spam: '<path d="M4 6.5h16M4 12h10M4 17.5h13"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l.9 12.2h9.2L17.5 7"/><path d="M10.5 10.5v5M13.5 10.5v5"/>',
  hook: '<path d="M12 3.5v9a3.2 3.2 0 01-6.4 0"/><circle cx="12" cy="3.5" r="1.6"/><path d="M17 10.5h3v6h-3z"/>',
  bot: '<rect x="4.5" y="7.5" width="15" height="11" rx="3"/><path d="M12 3.5v4M9 12.5h.01M15 12.5h.01M9.5 16h5"/>',
  link: '<path d="M10.5 13.5a3.5 3.5 0 005 0l2.5-2.5a3.5 3.5 0 00-5-5L11.5 7.5"/><path d="M13.5 10.5a3.5 3.5 0 00-5 0L6 13a3.5 3.5 0 005 5l1.5-1.5"/>',
  users: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><path d="M16 5.6a3 3 0 010 5.8M17.5 19c0-2.1-.7-3.8-2-4.7"/>',
  cases: '<path d="M6 4.5h9.5L19 8v11.5H6z"/><path d="M15 4.5V8h4"/><path d="M9 12h7M9 15.5h5"/>',
  settings: '<circle cx="12" cy="12" r="2.8"/><path d="M12 3.5v2.2M12 18.3v2.2M4.9 7.8l1.9 1.1M17.2 15.1l1.9 1.1M4.9 16.2l1.9-1.1M17.2 8.9l1.9-1.1"/>',
  admin: '<path d="M12 3.5l7 3v5c0 4-2.9 7.6-7 9-4.1-1.4-7-5-7-9v-5l7-3z"/><path d="M12 9.5v3.5M12 15.8v.01"/>',
  search: '<circle cx="11" cy="11" r="6.2"/><path d="M15.6 15.6L20 20"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M4.5 12.5l5 5 10-11"/>',
  arrow: '<path d="M5 12h13M13 6.5l5.5 5.5-5.5 5.5"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 11-2.2-5.3"/><path d="M19.8 4.5v4.2h-4.2"/>',
  logout: '<path d="M14 5.5H6.5v13H14"/><path d="M11 12h9M17 8.5l3.5 3.5-3.5 3.5"/>',
  bolt: '<path d="M13.2 3.5L6 13.2h4.6L10.2 20.5 17.6 10.6h-4.6l.2-7.1z"/>',
  lock: '<rect x="5.5" y="10.5" width="13" height="9.5" rx="2.4"/><path d="M8.8 10.5V8a3.2 3.2 0 016.4 0v2.5"/>',
  pulse: '<path d="M3 12h3.5l2-5.5 3.5 11 2.5-7 1.8 3.5H21"/>',
  server: '<rect x="4" y="4.5" width="16" height="6" rx="2"/><rect x="4" y="13.5" width="16" height="6" rx="2"/><path d="M7.5 7.5h.01M7.5 16.5h.01"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  crown: '<path d="M4.5 17.5h15l-1.2-8.4-3.9 2.9L12 6.2 9.6 12l-3.9-2.9z"/><path d="M4.5 20h15"/>',
  globe: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.4 2.4 3.6 5 3.6 8s-1.2 5.6-3.6 8c-2.4-2.4-3.6-5-3.6-8S9.6 6.4 12 4z"/>',
  key: '<circle cx="8" cy="15" r="3.5"/><path d="M10.6 12.4L19 4M15.5 4h3.5v3.5"/>',
  discord: '<path d="M8.5 7.5c2.3-1 4.7-1 7 0M8.5 7.5C6.4 9 5 11.6 4.6 15.4c1.5 1.6 3 2.4 4.6 2.6l1-1.6M15.5 7.5c2.1 1.5 3.5 4.1 3.9 7.9-1.5 1.6-3 2.4-4.6 2.6l-1-1.6"/><circle cx="9.6" cy="13" r=".9"/><circle cx="14.4" cy="13" r=".9"/>',
};

export function icon(name: string, size = 18, extra = ''): string {
  const path = PATHS[name] ?? PATHS.shield ?? '';
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ${extra} aria-hidden="true">${path}</svg>`;
}
