// Generates assets/stats.svg from the GitHub GraphQL API.
// No external services: runs in GitHub Actions with the built-in token.
// Usage: GITHUB_TOKEN=... node .github/scripts/stats.mjs <login>
import { writeFileSync, mkdirSync } from "node:fs";

const login = process.argv[2] || "thiagobrucezzi";
const token = process.env.GITHUB_TOKEN;
if (!token) throw new Error("GITHUB_TOKEN is required");

async function gql(query, variables) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "profile-stats" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

const { user } = await gql(`query($login:String!){ user(login:$login){ createdAt } }`, { login });

// contributionsCollection is limited to 1-year windows: walk year by year.
const days = new Map();
const now = new Date();
let from = new Date(user.createdAt);
while (from < now) {
  const to = new Date(Math.min(now.getTime(), from.getTime() + 364 * 864e5));
  const data = await gql(
    `query($login:String!,$from:DateTime!,$to:DateTime!){ user(login:$login){ contributionsCollection(from:$from,to:$to){
      contributionCalendar{ weeks{ contributionDays{ date contributionCount } } } } } }`,
    { login, from: from.toISOString(), to: to.toISOString() }
  );
  for (const w of data.user.contributionsCollection.contributionCalendar.weeks)
    for (const d of w.contributionDays) days.set(d.date, d.contributionCount);
  from = new Date(to.getTime() + 864e5);
}

const sorted = [...days.entries()].sort(([a], [b]) => a.localeCompare(b));
const total = sorted.reduce((s, [, c]) => s + c, 0);
const yearAgo = new Date(now.getTime() - 365 * 864e5).toISOString().slice(0, 10);
const last12 = sorted.filter(([d]) => d > yearAgo).reduce((s, [, c]) => s + c, 0);
const best = sorted.reduce((b, cur) => (cur[1] > b[1] ? cur : b), ["", 0]);
const activeDays = sorted.filter(([d, c]) => d > yearAgo && c > 0).length;

// Monthly buckets for the last 12 months (oldest → newest).
const months = [];
for (let i = 11; i >= 0; i--) {
  const m = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
  const key = m.toISOString().slice(0, 7);
  months.push({ key, label: m.toLocaleString("en-US", { month: "short", timeZone: "UTC" }), count: sorted.filter(([d]) => d.startsWith(key)).reduce((s, [, c]) => s + c, 0) });
}
const max = Math.max(1, ...months.map((m) => m.count));
const fmt = (n) => n.toLocaleString("en-US");

// ---------- SVG ----------
const W = 495, H = 195;
const chartX = 250, chartY = 40, chartW = 225, chartH = 110, gap = 4;
const bw = (chartW - gap * 11) / 12;
const bars = months.map((m, i) => {
  const h = Math.max(2, Math.round((m.count / max) * chartH));
  const x = chartX + i * (bw + gap), y = chartY + chartH - h;
  return `<rect class="bar" style="animation-delay:${(i * 0.06).toFixed(2)}s" x="${x.toFixed(1)}" y="${y}" width="${bw.toFixed(1)}" height="${h}" rx="2" fill="url(#g)"><title>${m.key}: ${m.count}</title></rect>` +
    `<text class="lbl" x="${(x + bw / 2).toFixed(1)}" y="${chartY + chartH + 14}" text-anchor="middle">${m.label[0]}</text>`;
}).join("");

const stat = (y, label, value, delay) =>
  `<g class="row" style="animation-delay:${delay}s"><text class="k" x="25" y="${y}">${label}</text><text class="v" x="225" y="${y}" text-anchor="end">${value}</text></g>`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="GitHub stats for ${login}">
<defs><linearGradient id="g" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#8B6BFF"/><stop offset="1" stop-color="#3EF0A1"/></linearGradient></defs>
<style>
  .t{font:600 15px 'Segoe UI',Ubuntu,sans-serif;fill:#3EF0A1}
  .k{font:400 12.5px 'Segoe UI',Ubuntu,sans-serif;fill:#8B95B8}
  .v{font:700 13px 'Segoe UI',Ubuntu,sans-serif;fill:#E6EBFF}
  .lbl{font:400 9px 'Segoe UI',Ubuntu,sans-serif;fill:#56607F}
  .sub{font:400 10px 'Segoe UI',Ubuntu,sans-serif;fill:#56607F}
  .bar{transform-box:fill-box;transform-origin:bottom;transform:scaleY(0);animation:grow .7s cubic-bezier(.2,.8,.2,1) forwards}
  .row{opacity:0;animation:fade .5s ease forwards}
  @keyframes grow{to{transform:scaleY(1)}}
  @keyframes fade{to{opacity:1}}
</style>
<rect width="${W}" height="${H}" rx="10" fill="#0d1117"/>
<text class="t" x="25" y="30">$ git log --stats</text>
${stat(62, "Total contributions", fmt(total), 0.1)}
${stat(88, "Last 12 months", fmt(last12), 0.2)}
${stat(114, "Active days (12m)", fmt(activeDays), 0.3)}
${stat(140, "Best day", best[1] ? `${fmt(best[1])} · ${best[0]}` : "—", 0.4)}
${stat(166, "On GitHub since", user.createdAt.slice(0, 4), 0.5)}
<text class="sub" x="${chartX}" y="30">contributions / month</text>
${bars}
</svg>
`;

mkdirSync("assets", { recursive: true });
writeFileSync("assets/stats.svg", svg);
console.log({ total, last12, activeDays, best, months: months.map((m) => `${m.key}=${m.count}`).join(" ") });
