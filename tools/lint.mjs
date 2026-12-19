// Korong repos' lint (same file in every repo; run by tools/pre-commit and `node tools/lint.mjs`).
// Each rule here is a mistake that already happened once, turned into a check instead of another line in CLAUDE.md.
// No dependencies. Messages are ASCII (Windows cp949 console) and say how to fix the root cause.
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const read = f => readFileSync(f, 'utf8');
const jsFiles = existsSync('js') ? readdirSync('js').filter(f => f.endsWith('.js')).map(f => 'js/' + f) : [];
const problems = [];
const report = (file, line, msg) => problems.push(`${file}:${line}: ${msg}`);
const eachLine = (file, fn) => read(file).split('\n').forEach((text, i) => fn(text, i + 1));

// 1. pure modules stay pure: no screen, storage or network, so tests can run them in node
const PURE = ['js/core.js', 'js/reading.js', 'js/texts.js', 'js/dev.js', 'js/devnotes-core.js'];
const PURE_IMPORTS = /from '\.\/(core|reading|texts)\.js'/;
for (const f of PURE.filter(existsSync)) eachLine(f, (t, n) => {
  if (/^\s*\/\//.test(t)) return;
  if (/\b(document|window|localStorage|sessionStorage|indexedDB|navigator)\b|\bfetch\(/.test(t))
    report(f, n, 'pure module touches the browser. Move this to the screen file (saju.js, app.js ...) and pass the value in.');
  if (/^\s*import\b/.test(t) && !PURE_IMPORTS.test(t))
    report(f, n, 'pure module imports a non-pure file. Pure files may import only core.js, reading.js, texts.js.');
});

// 2. CSS custom properties inside el(..., {style: {'--x': ...}}) are silently dropped by the browser
for (const f of jsFiles) eachLine(f, (t, n) => {
  if (/style:\s*\{[^}]*['"]--[\w-]+['"]\s*:/.test(t))
    report(f, n, "'--var' in a style object is ignored. Use node.style.setProperty('--var', value).");
});

// 3. no innerHTML with data (XSS). A fixed template literal with no ${} is fine.
for (const f of jsFiles) eachLine(f, (t, n) => {
  const m = t.match(/\.innerHTML\s*\+?=\s*(.*)$/);
  const rhs = m ? m[1].trim().replace(/;$/, '') : '', q = rhs[0], inner = rhs.slice(1, -1);
  const fixed = /['"`]/.test(q) && rhs.length > 1 && rhs.endsWith(q) && !inner.includes(q) && !inner.includes('${');
  if (m && !fixed)
    report(f, n, 'innerHTML with data. Build nodes with el() from ui.js and set textContent.');
});

// 4. an app stylesheet must not reuse a top-level class of the shared base.css (it silently merges both rules)
if (existsSync('css/base.css')) {
  const top = css => new Set([...css.matchAll(/^\.([\w-]+)\s*\{/gm)].map(m => m[1]));
  const base = top(read('css/base.css'));
  for (const f of readdirSync('css').filter(x => x.endsWith('.css') && x !== 'base.css').map(x => 'css/' + x)) eachLine(f, (t, n) => {
    const m = t.match(/^\.([\w-]+)\s*\{/);
    if (m && base.has(m[1]) && !t.includes('lint: override base'))
      report(f, n, `.${m[1]} is already a class in base.css. Pick a new class name, or end the line with /* lint: override base */ if you mean to change it.`);
  });
}

// 5. console output must be ASCII (Windows cp949 consoles crash or garble)
for (const f of jsFiles) eachLine(f, (t, n) => {
  const m = t.match(/console\.(log|warn|error|info)\((.*)\)/);
  if (m && /[^\x00-\x7f]/.test(m[2])) report(f, n, 'non-ASCII text in console output. Log ASCII only; show Korean to people via the screen.');
});

// 6. every Korong app shares one origin, so a service worker that deletes all other caches wipes the sibling apps' offline files
if (existsSync('sw.js') && /caches\.delete\(/.test(read('sw.js')) && !/startsWith\(/.test(read('sw.js')))
  report('sw.js', 1, "deletes the other apps' caches. Filter the keys by this app's own prefix: k.startsWith(CACHE.replace(/\\d+$/, '')) && k !== CACHE");

if (problems.length) {
  console.log('[korong lint] ' + problems.length + ' problem(s):\n' + problems.join('\n'));
  process.exit(1);
}
