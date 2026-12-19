import { initGame } from './game/index.js';
import { initHub } from './hub.js';

const params = new URLSearchParams(window.location.search);
const debug = params.has('debug');

let hub = null;
const game = initGame({
  onExit: () => hub?.closeGame(),
  debug,
});
hub = initHub({ game });
hub.syncRoute();

if (debug) {
  window.__ORBIT_APP_DEBUG__ = {
    openGame: () => hub.openGame(),
    closeGame: () => hub.closeGame(),
  };
}
