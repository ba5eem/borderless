// The map on /backend. What it says is in backend-data.js; wiring-map.js draws it.
import * as data from './backend-data.js';
import { drawMap } from './wiring-map.js';

drawMap(data, { over: true });
