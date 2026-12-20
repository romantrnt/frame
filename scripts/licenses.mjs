import { readFile, writeFile } from 'node:fs/promises';

const lockFile = new URL('../package-lock.json', import.meta.url);
const csvFile = new URL('../docs/npm-licenses.csv', import.meta.url);
const lock = JSON.parse(await readFile(lockFile, 'utf8'));
const overrides = new Map([['limiter@1.1.5', ['MIT', 'node_modules/limiter/LICENSE.txt']]]);
const quote = (value) => `"${String(value).replaceAll('"', '""')}"`;
const rows = [['name', 'version', 'license', 'path', 'dev', 'optional', 'peer', 'license_source']];
for (const path of Object.keys(lock.packages).filter(Boolean).sort()) {
  const record = lock.packages[path];
  const name =
    record.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
  const override = overrides.get(`${name}@${record.version}`);
  const license = record.license ?? override?.[0];
  if (!license) throw new Error(`Лицензия не указана для ${name}@${record.version}`);
  rows.push([
    name,
    record.version,
    license,
    path,
    Boolean(record.dev),
    Boolean(record.optional),
    Boolean(record.peer),
    record.license ? 'package-lock.json' : override[1],
  ]);
}
const csv = rows.map((row) => row.map(quote).join(',')).join('\n') + '\n';
if (process.argv.includes('--check')) {
  if ((await readFile(csvFile, 'utf8')) !== csv) {
    throw new Error('Обновите реестр командой node scripts/licenses.mjs');
  }
} else {
  await writeFile(csvFile, csv);
}
console.log(`Лицензии npm: ${rows.length - 1} записей.`);
