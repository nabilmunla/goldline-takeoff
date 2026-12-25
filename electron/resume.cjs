// v0.27 back where one was after "Restart" for an update: who was signed in and which project, sheet and view were open. Written only
// when the app closes to start the new version; for this Windows user on this PC alone (Windows encrypts it: safeStorage), used once,
// and no more than five minutes later. No password in it: the window checks the account as it is then (src/ui/resume.ts).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const MAX_AGE = 5 * 60 * 1000;

function create({ dir, safeStorage, log, plain = false }) {
  const file = path.join(dir, 'resume.bin');
  const drop = () => { try { fs.rmSync(file, { force: true }); } catch (_) { /* */ } };
  return {
    /** false: not kept (Windows can't encrypt here): the person signs in as always */
    save(what) {
      drop();
      try {
        const text = JSON.stringify({ at: Date.now(), what });
        if (!what || typeof what !== 'object' || text.length > 200000) return false;
        if (!plain && !safeStorage.isEncryptionAvailable()) return false;
        fs.writeFileSync(file, plain ? Buffer.from(text) : safeStorage.encryptString(text), { mode: 0o600 });
        return true;
      } catch (e) { log('resume: not kept: ' + (e.code || e.message)); drop(); return false; }
    },
    /** what was kept, once; null: nothing, too old, or not for this Windows user */
    take() {
      let raw;
      try { raw = fs.readFileSync(file); } catch (_) { return null; }
      drop();
      // (it could not be removed: not used either, or it would be there again next time)
      if (fs.existsSync(file)) { log('resume: could not be removed: not used'); return null; }
      try {
        const j = JSON.parse(plain ? raw.toString() : safeStorage.decryptString(raw)), age = Date.now() - j.at;
        return age >= 0 && age <= MAX_AGE && j.what && typeof j.what === 'object' ? j.what : null;
      } catch (_) { return null; }
    },
    drop,
  };
}
module.exports = { create, MAX_AGE };
