// Renders assets/stats.svg and assets/langs.svg from live GitHub data.
// Usage: GH_TOKEN=... GH_USER=mouadfhm node scripts/gen-stats.mjs
// A token with `repo` scope includes private repos; GITHUB_TOKEN alone sees public ones only.
import { writeFileSync, mkdirSync } from "node:fs";

const user = process.env.GH_USER || "mouadfhm";
const token = process.env.GH_TOKEN;
if (!token) throw new Error("GH_TOKEN is required");
const SKIP = /agent-testers|^CIVS|^Reefer_app_backend$|^test$/i; // third-party copies and vendored code
const IGNORE_LANG = new Set(["HTML", "C++", "CMake", "Swift", "C", "Objective-C", "Dockerfile", "Shell", "Batchfile", "Blade", "Smarty"]); // generated or scaffolding

async function gql(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "User-Agent": "profile-stats" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors || !json.data) throw new Error(JSON.stringify(json.errors || json));
  return json.data;
}

// The contribution calendar skips private repos unless the profile setting is on,
// so count my commits on each repo's default branch directly.
const since = new Date(Date.now() - 364 * 864e5);
since.setUTCHours(0, 0, 0, 0);
const HIST = `history(first:100,since:$since,author:{id:$id},after:$after){pageInfo{hasNextPage endCursor} nodes{committedDate}}`;
const { user: u } = await gql(`query($u:String!){user(login:$u){id
  repositories(ownerAffiliations:OWNER,first:100,isFork:false){totalCount nodes{name languages(first:12){edges{size node{name color}}}}}}}`, { u: user });
const dates = [];
for (const r of u.repositories.nodes) {
  let after = null;
  do {
    const d = await gql(`query($o:String!,$n:String!,$id:ID!,$since:GitTimestamp!,$after:String){repository(owner:$o,name:$n){defaultBranchRef{target{... on Commit{${HIST}}}}}}`,
      { o: user, n: r.name, id: u.id, since: since.toISOString(), after });
    const h = d.repository.defaultBranchRef?.target?.history;
    if (!h) break;
    dates.push(...h.nodes.map((c) => c.committedDate.slice(0, 10)));
    after = h.pageInfo.hasNextPage ? h.pageInfo.endCursor : null;
  } while (after);
}
const perDay = {};
for (const d of dates) perDay[d] = (perDay[d] || 0) + 1;
const days = [];
for (let t = since.getTime(); t <= Date.now(); t += 864e5) {
  const date = new Date(t).toISOString().slice(0, 10);
  days.push({ date, contributionCount: perDay[date] || 0 });
}
const cc = {
  totalCommitContributions: dates.length,
  activeDays: days.filter((d) => d.contributionCount).length,
  contributionCalendar: { weeks: Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => ({ contributionDays: days.slice(i * 7, i * 7 + 7) })) },
};

// streaks
let longest = 0, run = 0;
for (const d of days) { run = d.contributionCount ? run + 1 : 0; longest = Math.max(longest, run); }
let current = 0;
for (let i = days.length - 1; i >= 0; i--) {
  if (days[i].contributionCount) current++;
  else if (i === days.length - 1) continue; // today may be empty yet
  else break;
}

// languages
const langs = {};
for (const r of u.repositories.nodes) {
  if (SKIP.test(r.name)) continue;
  for (const e of r.languages.edges) {
    if (IGNORE_LANG.has(e.node.name)) continue;
    langs[e.node.name] ??= { size: 0, color: e.node.color || "#8b8fa3" };
    langs[e.node.name].size += e.size;
  }
}
const top = Object.entries(langs).sort((a, b) => b[1].size - a[1].size).slice(0, 6);
const total = top.reduce((s, [, l]) => s + l.size, 0);

const C = { bg: "#161a2e", line: "#262b47", text: "#eef0f7", mute: "#9aa0bd", accent: "#e8a838", accent2: "#c4602d" };
const FONT = `font-family="system-ui,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif"`;
const fmt = (n) => n.toLocaleString("en-US");

// stats card: 4 numbers + weekly bar chart
const weeks = cc.contributionCalendar.weeks.map((w) => w.contributionDays.reduce((s, d) => s + d.contributionCount, 0));
const max = Math.max(1, ...weeks);
const W = 900, H = 300, cx = 40, cy = 140, cw = W - 80, ch = 110, bw = cw / weeks.length;
const bars = weeks.map((v, i) => {
  const h = Math.max(2, (v / max) * ch);
  return `<rect x="${(cx + i * bw + 1).toFixed(1)}" y="${(cy + ch - h).toFixed(1)}" width="${(bw - 2).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="url(#g)" style="animation-delay:${i * 18}ms"/>`;
}).join("");
const nums = [
  [fmt(cc.totalCommitContributions), "commits, last 12 months"],
  [fmt(cc.activeDays), "days with commits"],
  [`${current} / ${longest}`, "current / longest streak, days"],
  [fmt(u.repositories.totalCount), "repositories"],
];
const numCols = [40, 300, 470, 720];
const stats = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="GitHub activity for ${user}">
<style>g.bars rect{transform-box:fill-box;transform-origin:bottom;animation:grow .8s cubic-bezier(.22,1,.36,1) both}
@keyframes grow{from{transform:scaleY(0)}to{transform:scaleY(1)}}@media(prefers-reduced-motion:reduce){g.bars rect{animation:none}}</style>
<defs><linearGradient id="g" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${C.accent2}"/><stop offset="1" stop-color="${C.accent}"/></linearGradient></defs>
<rect width="${W}" height="${H}" rx="16" fill="${C.bg}"/>
${nums.map(([n, l], i) => `<text x="${numCols[i]}" y="70" ${FONT} font-size="34" font-weight="700" letter-spacing="-1" fill="${C.text}">${n}</text><text x="${numCols[i]}" y="96" ${FONT} font-size="13" fill="${C.mute}">${l}</text>`).join("")}
<line x1="${cx}" y1="${cy + ch + 0.5}" x2="${cx + cw}" y2="${cy + ch + 0.5}" stroke="${C.line}"/>
<g class="bars">${bars}</g>
<text x="${cx}" y="${H - 18}" ${FONT} font-size="12" fill="${C.mute}">Commits per week, all repositories</text>
<text x="${cx + cw}" y="${H - 18}" ${FONT} font-size="12" fill="${C.mute}" text-anchor="end">updated ${new Date().toISOString().slice(0, 10)}</text>
</svg>`;

// languages card: one stacked bar + legend
const LW = 900, LH = 180;
let x = 40;
const segs = top.map(([, l]) => {
  const w = (l.size / total) * (LW - 80);
  const s = `<rect x="${x.toFixed(1)}" y="70" width="${Math.max(w - 3, 2).toFixed(1)}" height="14" rx="4" fill="${l.color}"/>`;
  x += w; return s;
}).join("");
const legend = top.map(([name, l], i) => {
  const lx = 40 + (i % 3) * 280, ly = 124 + Math.floor(i / 3) * 28;
  return `<circle cx="${lx + 6}" cy="${ly - 5}" r="6" fill="${l.color}"/><text x="${lx + 20}" y="${ly}" ${FONT} font-size="14" fill="${C.text}">${name} <tspan fill="${C.mute}">${((l.size / total) * 100).toFixed(1)}%</tspan></text>`;
}).join("");
const langsSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${LW}" height="${LH}" viewBox="0 0 ${LW} ${LH}" role="img" aria-label="Languages across my repositories">
<rect width="${LW}" height="${LH}" rx="16" fill="${C.bg}"/>
<text x="40" y="46" ${FONT} font-size="18" font-weight="700" fill="${C.text}">Languages I write most</text>
<text x="${LW - 40}" y="46" ${FONT} font-size="12" fill="${C.mute}" text-anchor="end">by code size, public and private repos</text>
${segs}${legend}</svg>`;

mkdirSync("assets", { recursive: true });
writeFileSync("assets/stats.svg", stats);
writeFileSync("assets/langs.svg", langsSvg);
console.log({ commits: cc.totalCommitContributions, activeDays: cc.activeDays, current, longest, repos: u.repositories.totalCount, top: top.map(([n]) => n) });
