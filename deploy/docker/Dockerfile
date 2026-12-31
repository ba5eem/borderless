# Borderless app image: web server, scanner jobs and their scheduler share it.
# The web app's TypeScript becomes the JavaScript the server serves (scripts/build-web.mjs).
# 22.18 is the first Node 22 that runs TypeScript; a full tag, so an older image kept on the server is not used.
FROM node:22.24-alpine AS web
WORKDIR /app
COPY scanner/package.json scanner/package-lock.json scanner/
RUN cd scanner && npm ci --ignore-scripts --no-audit --no-fund
COPY scripts/build-web.mjs scripts/
COPY web web
RUN node scripts/build-web.mjs

FROM node:22.24-alpine
RUN apk add --no-cache tzdata postgresql17-client bash
WORKDIR /app
COPY scanner/package.json scanner/package-lock.json scanner/
RUN cd scanner && npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY . .
COPY --from=web /app/dist dist
WORKDIR /app/scanner
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 JOB_BOARDS_FILE=/data/job_boards.json COMPANY_LINKS_FILE=/data/company_links.json
# Nothing here needs root: the web server runs as `node`, and so do the jobs the scheduler starts (#313).
RUN mkdir -p /data /backups && chown node:node /data /backups
USER node
CMD ["node", "src/server.js"]
