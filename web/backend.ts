// The map on /backend. What it says is in backend-data.ts; wiring-map.ts draws it.
import * as data from './backend-data.ts';
import { drawMap } from './wiring-map.ts';

drawMap(data, { over: true });
