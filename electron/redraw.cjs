// Windows unlocked or woken up, or the graphics process restarted: the graphics card's memory may have
// been emptied, and sheets already drawn show white. The window is told to draw them again:
// 'app:redraw' with the reason (preload.cjs: gt.onRedraw).
'use strict';

/** (once the app is ready: powerMonitor is not there before) */
function watchRedraw({ app, powerMonitor, send, log, delayMs = 1200 }) {
  let timer = null;
  // (a wake from sleep brings "resume" and "unlock-screen" together: one redraw, once the screen is back)
  const redraw = (why) => {
    log('redraw pages: ' + why);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; send('app:redraw', why); }, delayMs);
    if (timer.unref) timer.unref();
  };
  for (const ev of ['unlock-screen', 'resume']) powerMonitor.on(ev, () => redraw(ev));
  app.on('child-process-gone', (_e, d) => { if (d && d.type === 'GPU') redraw('graphics process ' + d.reason); });
}

module.exports = { watchRedraw };
