# Deploying Borderless

One droplet runs everything: PostgreSQL, the nightly scan, the web server and Caddy for HTTPS.
`setup.sh` installs and configures it; running it again is safe.

## First time

1. **DNS.** Add an **A record** for `borderless.cyclebyte.dev` pointing at the droplet's IP
   (`138.68.15.152`). Not a CNAME: a CNAME must point at another name, not an IP.
2. **Run the setup script on the droplet** as root:

   ```bash
   curl -fsSLO https://raw.githubusercontent.com/ba5eem/borderless/claude/brave-mendel-mftcvi/deploy/setup.sh
   sudo bash setup.sh --branch claude/brave-mendel-mftcvi
   ```

   Once the code is merged into the default branch, drop `--branch` (and use that branch in the URL).
   The script starts the first scan in the background; it takes about 4 minutes.
3. **Check** `https://borderless.cyclebyte.dev/` (the Pulse app) and `/health`. Health says `waiting` until the first scan
   finishes, then `ok`. Caddy gets the certificate on the first HTTPS request after DNS resolves.
4. **Optional:** point a free uptime monitor (UptimeRobot, Better Stack) at `/health`. It returns
   HTTP 503 when the last scan failed, is over 36 hours old, or more than half the boards errored.

## What it sets up

| Piece | Where |
|---|---|
| Code | `/opt/borderless` (git checkout) |
| Settings and database password | `/etc/borderless/borderless.env` (readable by root and the `borderless` user only) |
| Job board list the weekly re-check rewrites | `/var/lib/borderless/job_boards.json` |
| Database | PostgreSQL, database and role `borderless`, local connections only |
| Web server | `borderless-web.service`, on 127.0.0.1:3000 behind Caddy |
| Nightly scan | `borderless-daily.timer`, 02:15 Manila time |
| Weekly board re-check | `borderless-weekly.timer`, Sundays 01:15 Manila time |
| Backups | `borderless-backup.timer`, 04:00 Manila time, to `/var/backups/borderless`, 14 days kept |
| HTTPS | Caddy, `/etc/caddy/Caddyfile` |
| Firewall | ufw: SSH, 80, 443 only |

## Day to day

```bash
sudo bash /opt/borderless/deploy/update.sh
```

```bash
systemctl list-timers 'borderless-*'
```

```bash
journalctl -u borderless-daily --since today
```

```bash
sudo systemctl start borderless-daily
```

```bash
sudo -u borderless bash -c 'set -a; . /etc/borderless/borderless.env; cd /opt/borderless/scanner && node src/cli.js status'
```

Restore a backup:

```bash
sudo -u borderless bash -c 'set -a; . /etc/borderless/borderless.env; pg_restore --clean --if-exists -d "$DATABASE_URL" /var/backups/borderless/borderless-YYYY-MM-DD.dump'
```

Backups stay on the droplet. To survive losing the droplet, also turn on DigitalOcean's droplet
backups, or copy the dumps elsewhere.
