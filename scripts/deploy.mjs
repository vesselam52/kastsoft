// Siteyi derleyip GitHub Pages'e (gh-pages dalı) yükler: npm run deploy
import { execSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';

const run = (cmd, opts = {}) => execSync(cmd, { stdio: 'inherit', ...opts });
const env = {
  ...process.env,
  BASE_PATH: process.env.BASE_PATH || '/kastsoft',
  SITE_URL: process.env.SITE_URL || 'https://vesselam52.github.io',
  MSYS_NO_PATHCONV: '1',
};
const remote = execSync('git remote get-url origin').toString().trim();

run('npx astro build', { env });
writeFileSync('dist/.nojekyll', '');
rmSync('dist/.git', { recursive: true, force: true });
const g = { cwd: 'dist' };
run('git init -q -b gh-pages', g);
run('git add -A', g);
run(`git commit -q -m "Yayın ${new Date().toISOString()}"`, g);
run(`git push -f -q "${remote}" gh-pages`, g);
rmSync('dist/.git', { recursive: true, force: true });
console.log('\nYayınlandı: ' + env.SITE_URL + env.BASE_PATH + '/');
