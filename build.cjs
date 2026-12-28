'use strict';
const path = require('node:path');
require('esbuild').buildSync({
  entryPoints: [path.join(__dirname, 'browser-entry.js')],
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2020',
  minify: false,
  outfile: path.join(__dirname, 'dist/private-shuffle-v2.js')
});
