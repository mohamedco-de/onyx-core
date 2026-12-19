# Deploying Onyx Core

Target: a Debian/Ubuntu server with root SSH, nginx and a domain pointed at it.

1. Point the DNS record at the server (`onyx.capy-hub.space` A record, DNS only — the
   certificate is issued on the box, so the record must not be proxied during setup).
2. From the repo root on the server:

   ```bash
   DOMAIN=onyx.capy-hub.space bash deploy/install.sh
   ```

   The script installs Node 22 if needed, creates the `onyx` system user, copies the
   app to `/opt/onyx-core`, builds it, writes `.env` with a generated session secret,
   installs the systemd unit, configures nginx, and issues the certificate.
3. Fill the Discord values in `/opt/onyx-core/.env`, then `systemctl restart onyx-core`:

   | Variable | Where it comes from |
   | --- | --- |
   | `DISCORD_CLIENT_ID` | Discord Developer Portal → the app → OAuth2 → Client ID |
   | `DISCORD_CLIENT_SECRET` | same page → Reset Secret |
   | `DISCORD_TOKEN` | same app → Bot → Reset Token |
   | `OWNER_IDS` | Discord user IDs that get the operator panel, comma separated |

4. Redirect URI in the developer portal must be exactly
   `https://onyx.capy-hub.space/auth/callback`.

Updates: pull the new code into the repo directory and re-run the script. `.env` and
`data/` are kept.
