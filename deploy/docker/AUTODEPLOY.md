# Automatic deploys

Every merge to `main` goes live by itself. Cron on the server runs `autodeploy.sh` every two minutes. The server asks
GitHub; GitHub has no key to the server and nothing new is open to the internet.

1. **Notice.** There is a new commit on `main`. If only tests, docs or the iOS app changed, nothing is deployed.
2. **Wait.** The *Tests* workflow must have passed on that exact commit, and no scan may be running or about to start.
3. **Prepare.** It builds the image. It backs up the database if `scanner/db` changed. It adds the companies that changed in
   `data/job_boards.json` and `data/company_links.json` to the server's own lists and leaves the others as they are.
4. **Deploy.** It starts the new version and waits up to a few minutes for the page, its data and the sync.
5. **Go back.** If the site does not come up, the version before goes live again, with its lists. The database is never
   restored by itself. A failed commit is not tried again; the next merge is.

**Email.** The owner (`ADMIN_EMAIL` in `.env`) gets one email when a deploy fails, when the tests of a merge fail, or when the
script itself stops by an error. It goes through the Resend account that sends the sign-in codes. A deploy that works sends nothing.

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
