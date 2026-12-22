# Lavalink, one command

The music system needs a Lavalink node. Nothing else in the bot does.

## Docker (one command)

```bash
cd deploy/lavalink && docker compose up -d
```

That starts Lavalink 4.3.0 on port 2333 with the password `youshallnotpass`, with the YouTube plugin enabled. Change the password in both `docker-compose.yml` and `application.yml` before you expose the port.

## Without Docker (one command)

```bash
sudo bash deploy/lavalink/install.sh
```

Installs Java-checked Lavalink 4.3.0 into `/opt/onyx-lavalink`, runs it as the `onyxlava` user under systemd (`onyx-lavalink.service`), and prints the `.env` line to paste.

## Then, in the bot

```
LAVALINK_NODES=local|127.0.0.1:2333|youshallnotpass|false
```

Format: `name|host:port|password|secure`, comma-separated for more than one node. The dashboard's Music page turns from `offline` to the node name as soon as it connects.

## Notes

- `youtube-plugin` is fetched by Lavalink on first start, so the first boot needs outbound internet.
- If YouTube starts refusing playback, update the plugin version in `application.yml`; Lavalink picks it up on restart.
- A node that connects but never advances playback is a node problem, not a bot problem. Keep a second node in `LAVALINK_NODES` if you need a fallback.
