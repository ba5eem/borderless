# Deploying Borderless

Two ways to run it: **systemd and Caddy on one server** (this page, `setup.sh`) or **Docker Compose**
(`deploy/docker/`, quick start in the [main README](../README.md#run-it-yourself)). Both scan every hour at :05,
re-check job boards on Sundays and back up the database every night. Recovery is under
[Backups and the restore drill](#backups-and-the-restore-drill); before a release, see
[`docs/RELEASE.md`](../docs/RELEASE.md).

One droplet runs everything: PostgreSQL, the hourly scan, the web server and Caddy for HTTPS.
`setup.sh` installs and configures it; running it again is safe.

## First time

1. **DNS.** Add an **A record** for `borderless.cyclebyte.dev` pointing at the droplet's IP.
   Not a CNAME: a CNAME must point at another name, not an IP.
2. **Run the setup script on the droplet** as root:

   ```bash
   curl -fsSLO https://raw.githubusercontent.com/ba5eem/borderless/main/deploy/setup.sh
   sudo bash setup.sh
   ```

   To set up another branch, put its name in the URL and add `--branch <branch>`.
   The script starts the first scan in the background; it takes about 4 minutes.
3. **Check** `https://borderless.cyclebyte.dev/` (the Pulse app) and `/health`. Health says `waiting` until the first scan
   finishes, then `ok`. Caddy gets the certificate on the first HTTPS request after DNS resolves.
4. **Optional:** point a free uptime monitor (UptimeRobot, Better Stack) at `/health`. It returns
   HTTP 503 when the last scan failed, finished over 3 hours ago (two missed hourly runs; set `HEALTH_STALE_HOURS` to change it), or more than half the boards errored. It also
   does when no backup ended well for 26 hours or no weekly re-check for 8 days (`HEALTH_BACKUP_HOURS`, `HEALTH_WEEKLY_HOURS`; `0` turns
   one off, for a server without that job). `problems` in the answer says which. Deploys do not look at it: they ask `/ready`.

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
journalctl -u borderless-web --since '2 hours ago' | grep 'sign-in code' | tail -1
```

The form gives every address the same answer, so it does not reveal the owner's address.
Without `ADMIN_EMAIL` the page shows no Sign in button (open `/#owner` to see why).

### A CDN in front of the site

The server counts its limits (sign-in, `/mcp`, reading companies and roles) per visitor. It takes the
visitor's address from the end of `X-Forwarded-For`, where the one proxy in front of it writes it. That is right for
this setup and for `deploy/docker/`, and a visitor cannot make one up. With a CDN such as Cloudflare before that
proxy, the last address is the CDN's, and everyone behind it would share one limit (#349). Then:

1. Set `TRUST_PROXY=2` (the number of proxies that add an address) in the env file, and on Docker in
   `docker-compose.yml`, which sets it to 1.
2. Let the proxy keep what the CDN sent: Caddy's `trusted_proxies`, Traefik's `forwardedHeaders.trustedIPs`, with the CDN's
   addresses only.
3. Let the firewall take web requests from the CDN's addresses only. Otherwise a visitor who goes past the CDN can write any
   address there.

Requests that come with no visitor's own address (a proxy that passes none on, or a private one) share one limit for reading,
twenty times one visitor's, so that a wrong setting here does not lock everybody out. When it is reached, the web server's log says so once:
check `TRUST_PROXY` then. Requests made on the server itself, such as the health check, are not counted. Sign-in and `/mcp` have no such allowance.

### Reporting a bad listing (⚑ Report)

Every job row has a **⚑ Report** button: pick what is wrong (hybrid, office, limited to one
country, dead link, duplicate, not a job, wrong role type, something else) and the role becomes a
public GitHub issue labelled `from-app`, `bad-listing` and `listing:<reason>`, in the repository
named by `GITHUB_REPO` (default `ba5eem/borderless`). Only the signed-in owner's reports are filed
by the server, with what the scanner recorded about the role. To turn that on:

1. On GitHub: Settings → Developer settings → Fine-grained tokens → Generate new token.
   Repository access: only this repository. Permissions: **Issues: Read and write**. Nothing else.
2. Add it to the env file (`/etc/borderless/borderless.env`, or `deploy/docker/.env`) and restart
   the web server:

   ```
   GITHUB_TOKEN=github_pat_...
   GITHUB_REPO=ba5eem/borderless
   SITE_URL=https://borderless.cyclebyte.dev
   ```

   `SITE_URL` is the address people reach this site at. Issues with pictures are refused without it
   (`setup.sh` and `update.sh` fill it in from the domain Caddy serves).

Visitors, and the owner without a token, get the issue as a draft in the dialog: they read what it
shares, then open it on GitHub to send from their own account (`GITHUB_REPO` reaches the app through
`/health`, so drafts go to the same repository). Nothing is sent until they press Submit on GitHub,
and a link to a private research find is left out unless they add it, also of an issue the server
files. The server never files the same role and reason twice.

Visitors never have accounts: their watchlist, applications, saved searches, preferences, stats
and Claude key stay in their own browser, and ☰ More → ✦ Claude settings → Your data → Export
backup / Import backup moves them between browsers (a restore shows a preview first).

## What it sets up

| Piece | Where |
|---|---|
| Code | `/opt/borderless` (git checkout) |
| Settings, database password, owner email and Resend key | `/etc/borderless/borderless.env` (readable by root and the `borderless` user only) |
| Job board list and company links the weekly re-check rewrites | `/var/lib/borderless/job_boards.json`, `/var/lib/borderless/company_links.json` |
| Database | PostgreSQL, database and role `borderless`, local connections only |
| Web server | `borderless-web.service`, on 127.0.0.1:3000 behind Caddy; `borderless-web-next.service` on 3001, only during an update |
| Scan | `borderless-daily.timer`, every hour at :05 |
| Weekly board re-check | `borderless-weekly.timer`, Sundays 01:15 Manila time |
| Backups | `borderless-backup.timer`, 04:00 Manila time, to `/var/backups/borderless`, 14 days kept |
| HTTPS | Caddy, `/etc/caddy/Caddyfile` |
| Firewall | ufw: SSH, 80, 443 only |

## Day to day

```bash
sudo bash /opt/borderless/deploy/update.sh
```

### Updates without a gap

`update.sh` starts the new version on port 3001 (`borderless-web-next.service`) beside the one that is running. Once it
answers `GET /ready`, `borderless-web` restarts, and Caddy sends visitors to 3001 until it is back. If the new version does
not start, the running one is left alone and the code goes back. The companies that changed in `data/job_boards.json` and
`data/company_links.json` are taken over into the server's own lists in `/var/lib/borderless`, and the ones taken out there go; what
the weekly re-check found for the others stays (`setup.sh` does the same when it is run again). If a scan is running, that waits for it. The old version runs for a moment on the new tables, so a
migration must leave the old code working.

**Once, on a server set up before 1.8.0:** Caddy has to know about the second port. After the first update, install the
new settings (they replace changes you made to that file by hand), and reload:

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.before
```

```bash
sed 's/__DOMAIN__/borderless.cyclebyte.dev/' /opt/borderless/deploy/Caddyfile | sudo tee /etc/caddy/Caddyfile >/dev/null
```

```bash
sudo systemctl reload caddy
```

### Coming from a version before 1.7.3

**Once, when the server still runs a version before 1.7.3** (JavaScript): the update script it has does not build the
web app, so the site would stay down. Check that `node --version` is 22.18 or newer (`apt-get update && apt-get install nodejs`
if not), then start the new script instead (`main` stands for the branch the server follows):

```bash
sudo git -C /opt/borderless fetch origin main
```

```bash
sudo git -C /opt/borderless show FETCH_HEAD:deploy/update.sh | sudo tee /root/borderless-update.sh >/dev/null
```

```bash
sudo bash /root/borderless-update.sh
```

If the old script was run already, running `deploy/update.sh` again repairs it. Docker installs need none of this.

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

## Backups and the restore drill

`deploy/backup.sh` writes `borderless-YYYY-MM-DD.dump` (`pg_dump` custom format, dated in
`SCAN_TZ`) every night at 04:00 Manila time and deletes dumps older than 14 days. With systemd they
are in `/var/backups/borderless`; with Docker Compose in the `backups` volume, at `/backups` in the
`cron` container. They hold only the server's public data and the owner's admin data: visitors'
watchlists and applications are in their browsers and are never on the server.

Backups stay on the droplet. To survive losing the droplet, also turn on DigitalOcean's droplet
backups, or copy the dumps elsewhere.

**Restore drill** (about once a month, and before a release with migrations). Restore the newest
dump into a scratch database next to the live one, check it, and drop it. Nothing live is touched.

```bash
sudo ls -l /var/backups/borderless/
```

```bash
sudo -u postgres createdb -O borderless borderless_drill
```

```bash
sudo -u borderless bash -c 'set -a; . /etc/borderless/borderless.env; . /opt/borderless/deploy/pg-env.sh; pg_restore --no-owner -d borderless_drill /var/backups/borderless/borderless-YYYY-MM-DD.dump'
```

```bash
sudo -u borderless bash -c 'set -a; . /etc/borderless/borderless.env; cd /opt/borderless/scanner && DATABASE_URL="${DATABASE_URL%/*}/borderless_drill" node src/cli.js status'
```

`status` should list the last scans up to the night of the dump and a plausible number of open
postings. Then drop the scratch copy:

```bash
sudo -u postgres dropdb borderless_drill
```

With Docker Compose, everything of Borderless runs as the user `node`, not root (`migrate` and `cron` start as
root only to hand over the volumes and to schedule). `migrate` brings the tables up to date at each `up`, before
the app and `cron` start. Run commands in the `cron` container with `--user node`, as below, so that files stay
writable for the jobs. The same drill:

```bash
docker compose -p borderless exec cron ls -l /backups
```

```bash
docker compose -p borderless exec db createdb -U borderless borderless_drill
```

```bash
docker compose -p borderless exec --user node cron sh -c '. /app/deploy/pg-env.sh; pg_restore --no-owner -d borderless_drill /backups/borderless-YYYY-MM-DD.dump && cd /app/scanner && DATABASE_URL="${DATABASE_URL%/*}/borderless_drill" node src/cli.js status'
```

```bash
docker compose -p borderless exec db dropdb -U borderless borderless_drill
```

**Restoring for real** replaces the live database with the dump. `deploy/restore.sh` puts the dump into a new
database, brings its tables up to date, and only when all of that worked gives it the name of the live one. If anything
goes wrong, the live database is as it was. The one from before is kept under another name, which the script
prints, so the disk needs room for both. Stop the scan, the weekly re-check, the backup and the web server first, so
nothing is written that would be lost, then start them again; the next hourly scan catches up on whatever changed since the dump.

```bash
sudo systemctl stop borderless-daily.timer borderless-weekly.timer borderless-backup.timer borderless-daily.service borderless-weekly.service borderless-backup.service borderless-web
```

```bash
sudo bash /opt/borderless/deploy/restore.sh /var/backups/borderless/borderless-YYYY-MM-DD.dump
```

```bash
sudo systemctl start borderless-web borderless-daily.timer borderless-weekly.timer borderless-backup.timer
```

Once the site is as it should be, drop the database from before, with the name the script printed:

```bash
sudo -u postgres dropdb borderless_before_YYYYMMDD_HHMMSS
```

With Docker Compose, pause the automatic deploys if you have them (a deploy would start the site in the middle), stop the
site and `cron`, restore from a one-off `cron` container, and start everything again. Run these in `deploy/docker`:

```bash
~/bin/borderless-autodeploy pause
```

```bash
docker compose -p borderless stop web app-a app-b cron
```

```bash
docker compose -p borderless run --rm --no-deps --user node --entrypoint bash cron /app/deploy/restore.sh /backups/borderless-YYYY-MM-DD.dump
```

```bash
docker compose -p borderless up -d
```

```bash
~/bin/borderless-autodeploy resume
```

```bash
docker compose -p borderless exec db dropdb -U borderless borderless_before_YYYYMMDD_HHMMSS
```

`/health` reports `failing` until the first scan after the restore finishes, because the last scan
in the dump is older than `HEALTH_STALE_HOURS`. That is expected; `sudo systemctl start
borderless-daily` runs one now.

To rebuild a lost server: run `setup.sh` on the new one (First time, above), copy the dump to
`/var/backups/borderless/`, restore it as above, and copy back `/etc/borderless/borderless.env` if
you kept it (owner email, Resend key and GitHub token; the database password can stay the new one).
