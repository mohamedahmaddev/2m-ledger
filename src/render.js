'use strict';
const path = require('path');
const ejs = require('ejs');

let map = null;
try { map = require('./views.generated.js'); } catch (e) { map = null; }

function normalize(p) {
  const parts = [];
  for (const seg of String(p).split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function resolveInclude(originalPath, parsedPath, from) {
  const target = parsedPath || originalPath;
  const base = path.posix.dirname(from);
  const withExt = target.endsWith('.ejs') ? target : target + '.ejs';
  return normalize(path.posix.join(base, withExt));
}

// Renders a view from the compiled map (no filesystem access at runtime).
function render(name, data) {
  const key = normalize(name.endsWith('.ejs') ? name : name + '.ejs');
  if (!map || !map[key]) throw new Error('view not found: ' + key);
  return ejs.render(map[key], data, {
    filename: key,
    includer: (originalPath, parsedPath) => {
      const k = resolveInclude(originalPath, parsedPath, key);
      if (!map[k]) throw new Error('include not found: ' + k);
      return { filename: k, template: map[k] };
    },
  });
}

module.exports = { render, hasCompiled: Boolean(map) };
