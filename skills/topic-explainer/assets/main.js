// Entry point for every page: standalone topic, bundled topic, hub, notes, mocks.
import { createApp } from './app.js';
import { startPage } from './explainer.js';
import { startHub } from './hub.js';
import { startChat } from './chat.js';
import { watchMath } from './lib/math.js';

if (window.NODES || window.PACK) {
  const app = createApp();
  if (app.doc) startPage(app);
  startHub(app);
  startChat(app);
  watchMath();
}
