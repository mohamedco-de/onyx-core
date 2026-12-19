import config from '../config';

// Least privilege: exactly what the protection modules use, nothing more.
// No Administrator, no Manage Nicknames, no channel-overwrite powers beyond these.
export const BOT_PERMISSIONS = (
  128n + // View Audit Log          -> who did it (anti-nuke attribution)
  32n + // Manage Server            -> native AutoMod rules, lockdown
  268435456n + // Manage Roles        -> quarantine role, permission rollback
  16n + // Manage Channels           -> restore deleted channels, lockdown
  536870912n + // Manage Webhooks       -> kill webhook spam
  2n + // Kick Members               -> anti-raid and anti-nuke response
  4n + // Ban Members                -> anti-raid and anti-nuke response
  1099511627776n + // Moderate Members  -> timeouts
  1024n + // View Channels            -> read what is happening
  65536n + // Read Message History    -> anti-spam context
  8192n + // Manage Messages          -> delete spam
  2048n + // Send Messages             -> case notices
  16384n // Embed Links                -> formatted case notices
).toString();

/** The bot's install link, shared by the dashboard and the cards. */
export function inviteUrl(guildId?: string, state?: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId || 'CLIENT_ID',
    permissions: BOT_PERMISSIONS,
    scope: 'bot applications.commands',
  });
  if (guildId) {
    // preselect the server, but leave the picker usable: Discord ignores guild_id
    // for some servers (permission or guild state), and a locked picker then dead-ends.
    params.set('guild_id', guildId);
  }
  if (state) {
    // come back to the picker after the install instead of dead-ending in Discord
    params.set('redirect_uri', `${config.baseUrl}/auth/install-callback`);
    params.set('response_type', 'code');
    params.set('state', state);
  }
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}
