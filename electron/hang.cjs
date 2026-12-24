// The window stopped answering: what was it running? The window's JavaScript call stack goes into the
// log under "window not responding", with names and places taken out. Chromium hands the stack out only
// for a page that came with the Document-Policy header below (allowCallStacks).
'use strict';
const { scrub } = require('./anon.cjs');

const MAX_FRAMES = 40;
const MAX_CHARS = 4000;

/** the stack as it goes into the log ('' when there is nothing to say) */
function stackForLog(raw, who) {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  // (the app's own scripts: their name, line and column; the folder they sit in says who and where)
  const lines = raw.split(/\r?\n/).map((l) => l.trimEnd().replace(/file:\/\/.*\/(?=[^/]+:\d+:\d+)/g, '')).filter(Boolean);
  const keep = lines.slice(0, MAX_FRAMES);
  if (lines.length > keep.length) keep.push(`    (${lines.length - keep.length} more frames)`);
  const s = scrub(keep.join('\n'), who || {});
  return s.length > MAX_CHARS ? s.slice(0, MAX_CHARS - 20) + '\n    (cut)' : s;
}

/** on the app's own page (loaded from disk): call stacks may be read */
function allowCallStacks(session) {
  session.webRequest.onHeadersReceived({ urls: ['file://*/*'] }, (d, done) => {
    if (!/\.html([?#]|$)/i.test(d.url)) return done({});
    done({ responseHeaders: { ...d.responseHeaders, 'Document-Policy': ['include-js-call-stacks-in-crash-reports'] } });
  });
}

/** log when the window stops answering (and what it was running, once per hang) and when it answers again */
function watchHang(win, log, who, waitMs = 3000) {
  let asked = false;
  win.on('unresponsive', () => {
    log('window not responding');
    if (asked) return;
    asked = true;
    let ask;
    try { ask = Promise.resolve(win.webContents.mainFrame.collectJavaScriptCallStack()).catch(() => null); } catch (_) { ask = Promise.resolve(null); }
    // (it never settles when no JavaScript runs - a hang inside drawing)
    let timer;
    void Promise.race([ask, new Promise((r) => { timer = setTimeout(r, waitMs, undefined); })]).then((st) => {
      clearTimeout(timer);
      const s = stackForLog(st, who);
      log(s ? 'window not responding - it was running:\n' + s : st === undefined ? 'window not responding - no JavaScript running (or no answer in 3 s)' : 'window not responding - no call stack available');
    });
  });
  win.on('responsive', () => { asked = false; log('window responding again'); });
}

module.exports = { stackForLog, allowCallStacks, watchHang, MAX_FRAMES, MAX_CHARS };
