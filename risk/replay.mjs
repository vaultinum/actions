// Replays the scoring on past merged pull requests, each one judged only with what was known before it.
//   node replay.mjs kys-backend kys-web-app ...   [--show 5]
// Text rules need the patch, which the list does not give: they are left out of the replay.
import { execFileSync } from 'node:child_process';
import { profileFor } from './profiles.mjs';
import { LEVELS, assess, suggestReviewers, toPast } from './risk.mjs';

const args = process.argv.slice(2);
const showAt = args.indexOf('--show');
const show = showAt >= 0 ? Number(args[showAt + 1]) : 0;
const repos = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--show');
const BOT = /dependabot|github-actions|renovate|copilot|babelfish|claude/i;
const FIX = /^(fix|hotfix|revert)/i;

function load(repo) {
  for (const limit of ['100', '60', '30']) {
    try { return JSON.parse(execFileSync('gh', ['pr', 'list', '-R', `vaultinum/${repo}`, '--state', 'merged', '--limit', limit, '--json', 'number,title,author,reviews,files,mergedAt'], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })).map(toPast); } catch { /* retry */ }
  }
  return [];
}

const bySize = {};
const byLevelHit = Object.fromEntries(LEVELS.map((l) => [l, { n: 0, hit: 0, base: 0 }]));
const total = { base: 0, n: 0, level: Object.fromEntries(LEVELS.map((l) => [l, { n: 0, fixed: 0 }])), xxl: 0, hit: 0, judged: 0, hit1: 0 };
const fmt = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '-');
console.log('repo | PR | low medium high very-high | XXL | fix follow-up (low→very-high) | reviewer hit (1st / any of 2)');
for (const repo of repos) {
  const prs = load(repo).filter((p) => !BOT.test(p.author ?? '') && !/chore\(release\)|^Merge /.test(p.title)).sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt));
  const profile = profileFor(repo);
  const by = Object.fromEntries(LEVELS.map((l) => [l, { n: 0, fixed: 0 }]));
  let xxl = 0, judged = 0, hit = 0, hit1 = 0, base = 0;
  prs.forEach((p, i) => {
    const files = p.stats.map((s) => ({ path: s.path, additions: s.additions, deletions: s.deletions }));
    const result = assess({ files, messages: [p.title], profile });
    const fixed = prs.slice(i + 1).some((q) => FIX.test(q.title) && Date.parse(q.mergedAt) - Date.parse(p.mergedAt) <= 14 * 864e5 && q.files.some((x) => p.files.includes(x)));
    by[result.level].n += 1; by[result.level].fixed += fixed ? 1 : 0;
    const sz = (bySize[result.label] ??= { n: 0, fixed: 0 }); sz.n += 1; sz.fixed += fixed ? 1 : 0;
    if (result.label === 'XXL') xxl += 1;
    const actual = p.reviewers.map((r) => r.replace(/^app\//, '')).filter((r) => r !== p.author && !BOT.test(r));
    const history = prs.slice(Math.max(0, i - 99), i);
    if (actual.length && history.length >= 10) {
      const picks = suggestReviewers({ files, author: p.author, history, now: Date.parse(p.mergedAt), count: 2 }).map((r) => r.login);
      const seen = new Map(); for (const q of history) for (const r of q.reviewers) { const k = r.replace(/^app\//, ''); if (k !== p.author && !BOT.test(k)) seen.set(k, (seen.get(k) ?? 0) + 1); }
      const common = [...seen].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => k);
      base += common.some((x) => actual.includes(x)) ? 1 : 0;
      const lv = byLevelHit[result.level]; lv.n += 1; lv.hit += picks.some((x) => actual.includes(x)) ? 1 : 0; lv.base += common.some((x) => actual.includes(x)) ? 1 : 0;
      judged += 1; hit += picks.some((x) => actual.includes(x)) ? 1 : 0; hit1 += picks[0] && actual.includes(picks[0]) ? 1 : 0;
    }
    if (show && i >= prs.length - show) console.log(`   #${p.number} ${result.level.padEnd(9)} ${result.label.padEnd(3)} ${p.title.slice(0, 60)} ← ${result.hits.map((h) => h.reason).join('; ').slice(0, 90)}`);
  });
  for (const l of LEVELS) { total.level[l].n += by[l].n; total.level[l].fixed += by[l].fixed; }
  total.xxl += xxl; total.judged += judged; total.hit += hit; total.hit1 += hit1; total.base += base;
  console.log(`${repo} | ${prs.length} | ${LEVELS.map((l) => by[l].n).join(' ')} | ${xxl} | ${LEVELS.map((l) => fmt(by[l].fixed, by[l].n)).join(' ')} | ${fmt(hit1, judged)} / ${fmt(hit, judged)} (${judged} PRs)`);
}
const n = LEVELS.reduce((s, l) => s + total.level[l].n, 0);
console.log(`reviewer baseline (the 2 most frequent reviewers of the repo, files ignored): ${fmt(total.base, total.judged)}`);
console.log(`reviewer hit by level, files vs baseline: ${LEVELS.map((l) => `${l} ${fmt(byLevelHit[l].hit, byLevelHit[l].n)} vs ${fmt(byLevelHit[l].base, byLevelHit[l].n)} (${byLevelHit[l].n})`).join(' · ')}`);
console.log(`fix follow-up by size: ${['XS', 'S', 'M', 'L', 'XL', 'XXL'].map((s) => `${s} ${fmt(bySize[s]?.fixed ?? 0, bySize[s]?.n ?? 0)} (${bySize[s]?.n ?? 0})`).join(' · ')}`);
console.log(`TOTAL | ${n} | ${LEVELS.map((l) => `${total.level[l].n} (${fmt(total.level[l].n, n)})`).join(' ')} | ${total.xxl} | ${LEVELS.map((l) => fmt(total.level[l].fixed, total.level[l].n)).join(' ')} | ${fmt(total.hit1, total.judged)} / ${fmt(total.hit, total.judged)} (${total.judged} PRs)`);
