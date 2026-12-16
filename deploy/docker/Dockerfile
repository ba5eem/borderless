# Borderless app image: web server, scanner jobs and their scheduler share it.
FROM node:22-alpine
RUN apk add --no-cache tzdata postgresql17-client bash
WORKDIR /app
COPY scanner/package.json scanner/package-lock.json scanner/
RUN cd scanner && npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY . .
WORKDIR /app/scanner
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 JOB_BOARDS_FILE=/data/job_boards.json COMPANY_LINKS_FILE=/data/company_links.json
CMD ["node", "src/server.js"]
