# Deploying Borderless

One droplet runs everything: PostgreSQL, the hourly scan, the web server and Caddy for HTTPS.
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
   HTTP 503 when the last scan failed, finished over 3 hours ago (two missed hourly runs; set `HEALTH_STALE_HOURS` to change it), or more than half the boards errored.

## Owner sign-in (milestone 6)

Only the owner signs in; visitors never need to. Codes are emailed through [Resend](https://resend.com),
because DigitalOcean blocks outgoing mail ports.

1. In Resend, add the domain `cyclebyte.dev` and add the SPF and DKIM records it shows to the
   domain's DNS. Wait until Resend says the domain is verified.
2. Create a Resend API key with "Sending access" only.
3. On the droplet, fill in the three settings `setup.sh` left empty:

   ```bash
   sudoedit /etc/borderless/borderless.env
   ```

   ```
   ADMIN_EMAIL=you@example.com
   MAIL_FROM=Borderless <login@cyclebyte.dev>
   RESEND_API_KEY=re_...
   ```

4. Restart the web server:

   ```bash
   sudo systemctl restart borderless-web
   ```

5. Open `https://borderless.cyclebyte.dev/#owner`, or the **Sign in** button at the end of the
   header, and ask for a code.

**Quick start without email:** set only `ADMIN_EMAIL`, restart, ask for a code, and read it from
the web server's log (only someone with a shell on the server can). Add Resend later to get codes
by email instead.

If the email never arrives, the reason is in the web server's log:

```bash
journalctl -u borderless-web --since '10 min ago' | grep 'sign-in code'
```

The form gives every address the same answer, so it does not reveal the owner's address.
Without `ADMIN_EMAIL` the page shows no Sign in button (open `/#owner` to see why).
### Reporting a bad listing (⚑ Report)

Every job row has a **⚑ Report** button: pick what is wrong (hybrid, office, limited to one
country, dead link, duplicate, not a job, wrong role type) and the role becomes a GitHub issue
labelled `from-app`, `bad-listing` and `listing:<reason>`, with what the scanner recorded about
it. To have the server file the issue for you while you are signed in:

1. On GitHub: Settings → Developer settings → Fine-grained tokens → Generate new token.
   Repository access: only this repository. Permissions: **Issues: Read and write**. Nothing else.
2. Add it to the env file (`/etc/borderless/borderless.env`, or `deploy/docker/.env`) and restart
   the web server:

   ```
   GITHUB_TOKEN=github_pat_...
   GITHUB_REPO=ba5eem/borderless
   ```

Without the token, or when you are not signed in, the button still works: it opens a pre-filled
GitHub issue to send from your own account. The same role and reason is never filed twice.

Visitors never have accounts: their watchlist, applications, stats and Claude key stay in
their own browser, and Settings → Export backup / Import backup moves them between browsers.

## What it sets up

| Piece | Where |
|---|---|
| Code | `/opt/borderless` (git checkout) |
| Settings, database password, owner email and Resend key | `/etc/borderless/borderless.env` (readable by root and the `borderless` user only) |
| Job board list and company links the weekly re-check rewrites | `/var/lib/borderless/job_boards.json`, `/var/lib/borderless/company_links.json` |
| Database | PostgreSQL, database and role `borderless`, local connections only |
| Web server | `borderless-web.service`, on 127.0.0.1:3000 behind Caddy |
| Scan | `borderless-daily.timer`, every hour at :05 |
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
