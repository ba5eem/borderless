#!/usr/bin/env node
// Starts the web server. Systemd, Docker and the docs name this file; the code is in server.ts.
import { main } from './server.ts';

await main();
