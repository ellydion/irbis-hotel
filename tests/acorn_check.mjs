// Проверка: скрипты сайта разбираются как модули ES2018 (Chromium 64+). Без ?., ??, catch без переменной и прочего нового
// синтаксиса, иначе встроенный браузер телевизора на Chromium 61-79 вообще не запустит скрипт (форма заявки не заработает).
// Запуск: node tests/acorn_check.mjs [путь_к_acorn.mjs]   (код выхода 0 - всё разбирается, 1 - ошибка, 2 - парсер acorn не найден)
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const candidates = [process.argv[2], process.env.ACORN,
  '/opt/npm-tools/node_modules/acorn/dist/acorn.mjs', '/opt/node-tools/node_modules/acorn/dist/acorn.mjs',
  path.join(root, 'node_modules/acorn/dist/acorn.mjs')].filter(Boolean);
const found = candidates.find((p) => existsSync(p));
if (!found) { console.log('acorn не найден (укажите путь аргументом или в ACORN)'); process.exit(2); }
const acorn = await import(pathToFileURL(found).href);

const dir = path.join(root, 'site', 'js');
let bad = 0;
for (const f of readdirSync(dir).filter((n) => n.endsWith('.js')).sort()) {
  try {
    acorn.parse(readFileSync(path.join(dir, f), 'utf8'), { ecmaVersion: 2018, sourceType: 'module' });
    console.log(`ES2018 ok    site/js/${f}`);
  } catch (e) {
    bad++;
    console.log(`ES2018 FAIL  site/js/${f}: ${e.message}`);
  }
}
process.exit(bad ? 1 : 0);
