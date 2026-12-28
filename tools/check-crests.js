// Run from the project root with the two local CyberFoot exports.
'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const read = path => fs.readFileSync(path, 'utf8');
const crests = JSON.parse(read('assets/crests.json'));
const files = new Set(fs.readdirSync('assets/crests'));
const source = read('assets/app.js');
const start = source.indexOf('function badge(');
assert.ok(start >= 0);
const render = vm.runInNewContext('(' + source.slice(start,source.indexOf('\n}',start)+2) + ')', {
  badges:crests, team:t=>t, esc:s=>s
});
const paths = new Map();
for (const [key,origin] of Object.entries(crests)) {
  const html = render({badge:key});
  const filename = html.match(/src="crests\/([a-zA-Z0-9_-]+\.webp)"/i)?.[1];
  assert.ok(files.has(filename), `${key}: missing asset for ${origin}`);
  assert.ok(!paths.has(filename), `${key}: file collision with ${paths.get(filename)}`);
  paths.set(filename,key);
}
assert.equal(paths.size,files.size);
assert.match(crests.atleticomadrid_esp,/spain\/atletico-madrid\//);
assert.match(crests.vasco,/brazil\/vasco-da-gama\//);
assert.match(crests.strasbourg_fra,/france\/rc-strasbourg-alsace\//);
assert.match(crests.al_ain_emi,/uae\/al-ain\//);
assert.match(render({name:'Unknown',badge:'../club'}),/badge mono/);
for (const file of ['previous-save-6','goal-scan-8']) {
  const world = JSON.parse(read(`build/${file}.json`));
  const clubs = Object.values(world.teams).filter(t=>!t.national);
  const visible = t=>render(t).startsWith('<img');
  const count = clubs.filter(visible).length;
  assert.ok(clubs.filter(t=>t.country===65).every(visible));
  assert.ok(count>=1253);
  console.log(`OK: ${world.year}: ${count}/${clubs.length} clubs, ${clubs.length-count} fallbacks`);
}
