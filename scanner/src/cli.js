#!/usr/bin/env node
// Runs a scanner command. Cron, systemd and Docker name this file, and autodeploy.sh looks for it
// among the running processes, so that it does not deploy during a scan. The code is in cli.ts.
import { main } from './cli.ts';

await main(process.argv.slice(2));
