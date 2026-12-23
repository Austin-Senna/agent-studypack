// Copy a built pack and put a fake `claude` and saved state into every page, so the chat, the
// levels and a level-up can be seen from disk:
//   node test/preview.mjs <bundle dir> <out dir> [setup.json]
// setup.json: { fake: options for fakeClaude, local: {localStorage key: value}, run: "script" }
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fakeClaude } from './fake-claude.mjs';

const [bundle, out, setupPath] = process.argv.slice(2);
if (!bundle || !out) { console.error('usage: node test/preview.mjs <bundle dir> <out dir> [setup.json]'); process.exit(2); }
const { fake = {}, local = {}, run = '' } = setupPath ? JSON.parse(readFileSync(setupPath, 'utf8')) : {};
cpSync(bundle, out, { recursive: true });
const safe = (text) => text.replace(/<\//g, '<\\/');
const script = `<script>
localStorage.clear();
for (const [k, v] of Object.entries(${safe(JSON.stringify(local))})) localStorage.setItem(k, JSON.stringify(v));
window.claude = (${fakeClaude})(${safe(JSON.stringify(fake))});
window.fetch = async () => new Response(${safe(JSON.stringify(readFileSync(`${bundle}/pack.json`, 'utf8')))});
addEventListener('load', () => setTimeout(async () => { const wait = (ms) => new Promise(r => setTimeout(r, ms)); ${run} }, 300));
</script>`;
for (const page of readdirSync(out).filter(f => f.endsWith('.html'))) {
  const html = readFileSync(`${out}/${page}`, 'utf8');
  writeFileSync(`${out}/${page}`, html.replace(/<body[^>]*>/, (body) => body + script));
}
