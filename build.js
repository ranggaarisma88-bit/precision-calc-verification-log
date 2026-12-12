// Build script.js from ordered source parts. Run: node build.js
const fs = require('fs');
const path = require('path');
const parts = [
  'src/01-config-auth-ui.js',
  'src/02-sync-offline.js',
  'src/03-filters.js',
  'src/04-dashboard-charts.js',
  'src/05-reminders-reports.js',
  'src/06-events-pwa-init.js',
];
const output = parts.map(p => fs.readFileSync(path.join(__dirname, p), 'utf8')).join('\n');
fs.writeFileSync(path.join(__dirname, 'script.js'), output, 'utf8');
console.log('Built script.js from ' + parts.length + ' source parts.');
