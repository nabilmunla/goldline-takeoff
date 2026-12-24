// defaults.json as somebody writes it by hand: JSON, or with single backslashes in a Windows path
// ("S:\Tenders", "\\server\share").
'use strict';

const read = (t) => { try { const j = JSON.parse(t); return j && typeof j === 'object' ? j : null; } catch (_) { return null; } };
/** "S:\tenders" reads as JSON too - with a TAB in the path (\t \n \b \f \r are all folder names' first letters) */
const mangled = (j) => typeof j.dataRoot === 'string' && /[\x00-\x1f]/.test(j.dataRoot);

/** what the file says, or null when it can't be made out */
function parseDefaults(text) {
  const t = String(text).replace(/^\uFEFF/, '');
  const asWritten = read(t);
  if (asWritten && !mangled(asWritten)) return asWritten;
  // every backslash taken as one. First leaving \" a quote (in another setting); then that one too
  // (a path that ends in a backslash).
  return read(t.replace(/\\(?!")/g, '\\\\')) || read(t.replace(/\\/g, '\\\\')) || asWritten;
}

module.exports = { parseDefaults };
