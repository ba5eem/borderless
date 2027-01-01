# Automatic deploys

Every merge to `main` goes live by itself. Cron on the server runs `autodeploy.sh` every two minutes. The server asks
GitHub; GitHub has no key to the server and nothing new is open to the internet.

1. **Notice.** There is a new commit on `main`. If only tests, docs or the iOS app changed, nothing is deployed.
2. **Wait.** The *Tests* workflow must have passed on that exact commit, and no scan may be running or about to start
   (the hourly one at :05, the weekly re-check on Sundays at 01:15).
3. **Prepare.** It builds the image. It backs up the database if `scanner/db` changed, to `/backups/borderless-<day>-before-<commit>-<time>.dump`
   in the `cron` container; the log names it. In the server's own lists it takes over the companies that changed in
   `data/job_boards.json` and `data/company_links.json`, removes the ones taken out there, and leaves the others as they are.
4. **Deploy.** It replaces one of the two app containers at a time (below) and waits up to a few minutes for the page, its
   data and the sync.
5. **Go back.** If the new version does not get ready, the old one never stopped answering, and the replaced container goes
   back too, with the lists. The database is never put back by itself: that would lose what was written since the copy, and the old
   version can use the new tables (below). To put it back anyway, pause the deploys, take the dump the log names and follow
   [Restoring for real](../README.md#backups-and-the-restore-drill). A failed commit is not tried again; the next merge is.

**Email.** The owner (`ADMIN_EMAIL` in `.env`) gets one email when a deploy fails, when the tests of a merge fail, or when the
script itself stops by an error. It goes through the Resend account that sends the sign-in codes. A deploy that works sends nothing.

## Without a gap

`borderless-web-1` is a small gateway (Caddy, settings in `gateway/Caddyfile`). It has the name, port and network the app
used to have, so the proxy in front of it needs no change. Behind it the app runs twice, as `app-a` and `app-b`. The
gateway asks both every second whether they are ready (`GET /ready`) and sends every visitor to `app-a`, or to `app-b`
while `app-a` is not ready.

A deploy replaces `app-b` and waits until it is ready, then does the same with `app-a`. A container that is told to stop
first says it is not ready, for 3 seconds, and then finishes the requests it has begun (up to 20 seconds).

- The old version runs for a minute on the new tables, so **a migration must leave the old code working**: add first, and
  remove in a later release. Going back after a failed deploy counts on it too. `deploy.test.ts` refuses a new migration that
  removes, renames or tightens something, unless a line that starts with `-- old version: ` says why it is fine.
- The second app container needs memory of its own, about as much as the first.
- `docker compose up -d` by hand stops both app containers before it starts them. Visitors then wait, for up to 45 seconds,
  instead of getting an error. To avoid the wait, in `deploy/docker`, run the three commands below, each after
  `docker ps` shows the one before as `healthy`.

```bash
docker compose -p borderless up -d --build app-b
```

```bash
docker compose -p borderless up -d --no-deps app-a
```

```bash
docker compose -p borderless up -d
```

After a change to `gateway/Caddyfile` by hand (the deploy script does this itself):

```bash
docker exec borderless-web-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
```

**The first time (from a version before 1.8.0), copy `autodeploy.sh` again before merging.** The new copy switches to the
gateway in well under a second; the old copy still works, but takes the site down for about 20 seconds that once, and makes
visitors wait at each later deploy.

It works in its own checkout, `~/borderless-live`, and only with the Compose project `borderless`.

## On the server

```bash
~/bin/borderless-autodeploy status   # what is live, what is waiting, the last log lines
~/bin/borderless-autodeploy pause    # stop deploying; resume starts it again
~/bin/borderless-autodeploy test-email   # see whether the emails arrive
```

The log is `~/.local/state/borderless-deploy/log`, the last build's output `build.log` next to it. To try a failed commit
again, delete the file `failed` there.

## Install

The user needs to be in the `docker` group. The script is copied, so that a merge cannot change how it is deployed: after
changing `autodeploy.sh`, copy it again.

```bash
install -Dm755 deploy/docker/autodeploy.sh ~/bin/borderless-autodeploy
mkdir -p ~/.local/state/borderless-deploy
git rev-parse HEAD > ~/.local/state/borderless-deploy/deployed   # the commit that is live now
(crontab -l; echo '*/2 * * * * $HOME/bin/borderless-autodeploy >> $HOME/.local/state/borderless-deploy/cron.log 2>&1') | crontab -
```
