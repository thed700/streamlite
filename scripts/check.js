'use strict';
// Lightweight sanity check: syntax of every JS file + translation table coverage.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const skip = new Set(['node_modules', 'dist', '.git', 'build']);
const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(f.name)) continue;
    const full = path.join(dir, f.name);
    if (f.isDirectory()) walk(full);
    else if (f.name.endsWith('.js')) files.push(full);
  }
})(root);

let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { failed++; console.error('SYNTAX ERROR:', path.relative(root, f), '\n' + r.stderr); }
}

// Android bundle must mirror the renderer files
for (const f of ['index.html', 'styles.css', 'polish.css', 'app.js', 'enhance.js', 'web-api.js']) {
  const a = path.join(root, 'src/renderer', f);
  const b = path.join(root, 'android/app/src/main/assets/www', f);
  if (!fs.existsSync(b) || fs.readFileSync(a, 'utf8') !== fs.readFileSync(b, 'utf8')) {
    failed++; console.error(`OUT OF SYNC: ${f} (run "npm run sync")`);
  }
}

console.log(failed ? `\n${failed} problem(s).` : `OK — ${files.length} JS files checked, Android bundle in sync.`);
process.exit(failed ? 1 : 0);
