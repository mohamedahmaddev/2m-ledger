'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'views');
const out = {};

(function walk(d, prefix) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    const rel = (prefix ? prefix + '/' : '') + f;
    if (fs.statSync(p).isDirectory()) walk(p, rel);
    else if (f.endsWith('.ejs')) out[rel] = fs.readFileSync(p, 'utf8');
  }
})(dir, '');

fs.writeFileSync(path.join(root, 'src', 'views.generated.js'), 'module.exports = ' + JSON.stringify(out) + ';\n');
console.log('compiled views:', Object.keys(out).length);

const schema = fs.readFileSync(path.join(root, 'src', 'schema.sql'), 'utf8');
fs.writeFileSync(path.join(root, 'src', 'schema.generated.js'), 'module.exports = ' + JSON.stringify(schema) + ';\n');
console.log('compiled schema:', schema.length, 'chars');
