// The match engine, read from the same page the players use (public/index.html, between the //<engine> markers),
// so the server and every device run exactly the same code. Files starting with _ are not API routes.
import fs from 'node:fs';
import path from 'node:path';

let cached = null;
export function engineFrom(html) {
  const parts = [];
  const re = /\/\/<engine>[^\n]*\n([\s\S]*?)\n\/\/<\/engine>/g;
  let m;
  while ((m = re.exec(html))) parts.push(m[1]);
  if (parts.length < 2) throw new Error('engine markers not found');
  const src = parts.join('\n') + '\nreturn {TEAMS,F,T,TXK,TX0,PIK,txFix,txOf,fitXI,profileOf,playMatch,shootout,stateAt,TXP,teamM,possOf,rateOf,verOf,mulberry32,cutPlan,cutAt,cutEnd,squadTeam,homeOf,bestSetup,ratePlayers,AUC};';
  const E = new Function(src)();
  // which engine this is: pages that still run an older one load again before the next match
  let h = 0; for (const p of parts) for (let i = 0; i < p.length; i++) h = Math.imul(h, 31) + p.charCodeAt(i) | 0;
  E.id = h >>> 0;
  return E;
}
export function engine() {
  if (cached) return cached;
  const file = [path.join(process.cwd(), 'public', 'index.html'), path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public', 'index.html')]
    .find(f => { try { return fs.statSync(f).isFile(); } catch { return false; } });
  if (!file) throw new Error('index.html not found for the match engine');
  cached = engineFrom(fs.readFileSync(file, 'utf8'));
  return cached;
}
