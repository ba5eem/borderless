# Borderless app image: web server, scanner jobs and their scheduler share it.
FROM node:22-alpine
RUN apk add --no-cache tzdata postgresql17-client bash
WORKDIR /app
COPY scanner/package.json scanner/package-lock.json scanner/
RUN cd scanner && npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY . .
WORKDIR /app/scanner
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 JOB_BOARDS_FILE=/data/job_boards.json COMPANY_LINKS_FILE=/data/company_links.json
# Nothing here needs root: the web server runs as `node`, and so do the jobs the scheduler starts (#313).
RUN mkdir -p /data /backups && chown node:node /data /backups
USER node
CMD ["node", "src/server.js"]
