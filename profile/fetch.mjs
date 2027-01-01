// Public GitHub numbers -> profile/github.json, solved.ac numbers -> profile/solved.json.
// Without a token (GitHub only), or if anything fails, the last numbers are kept.
import { readFileSync, writeFileSync } from "node:fs";
const file = new URL("./github.json", import.meta.url);
const { username: u, solved: handle } = JSON.parse(readFileSync(new URL("./config.json", import.meta.url)));
const LEVELS = ["NONE", "FIRST_QUARTILE", "SECOND_QUARTILE", "THIRD_QUARTILE", "FOURTH_QUARTILE"];

export async function collect(api) {
  const user = await api(`/users/${u}`);
  const repos = [];
  for (let p = 1, got; (got = await api(`/users/${u}/repos?per_page=100&page=${p}`)).length; p++) { repos.push(...got); if (got.length < 100) break; }
  const languages = {};
  for (const r of repos.filter(r => !r.fork && !r.private))
    for (const [k, v] of Object.entries(await api(`/repos/${r.full_name}/languages`))) languages[k] = (languages[k] ?? 0) + v;
  const count = async q => (await api(`/search/${q}&per_page=1`)).total_count;
  const query = `query($u:String!){user(login:$u){contributionsCollection{contributionCalendar{weeks{contributionDays{date contributionCount contributionLevel}}}}}}`;
  const cal = await api("/graphql", { query, variables: { u } });
  const days = cal.data.user.contributionsCollection.contributionCalendar.weeks.flatMap(w => w.contributionDays)
    .map(d => [d.date, LEVELS.indexOf(d.contributionLevel), d.contributionCount]);
  if (days.length < 360) throw new Error(`only ${days.length} days`);
  return { fetched: days.at(-1)[0], commits: await count(`commits?q=author:${u}`), prs: await count(`issues?q=author:${u}+type:pr`),
    issues: await count(`issues?q=author:${u}+type:issue`), repos: user.public_repos, followers: user.followers, languages, days };
}

// solved.ac's own API needs a key, so the numbers are read from the public mazassumnida badge. The tier follows from the rating.
const STEPS = [30, 60, 90, 120, 150, 200, 300, 400, 500, 650, 800, 950, 1100, 1250, 1400, 1600, 1750, 1900, 2000, 2100, 2200, 2300, 2400, 2500, 2600, 2700, 2800, 2850, 2900, 2950];
const tier = i => `${["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Ruby"][Math.floor(i / 5)]} ${5 - i % 5}`;
export function readBadge(svg) {
  const get = name => { const m = svg.match(new RegExp(`class="${name}"[^>]*>([\\d,]+)<`)); if (!m) throw new Error(`no ${name}`); return +m[1].replaceAll(",", ""); };
  const rating = get("rate value"), i = STEPS.findLastIndex(s => s <= rating), goal = STEPS[i + 1];
  if (i < 0 || !goal || !tier(i).endsWith(` ${get("tier-number")}`)) throw new Error(`rating ${rating} does not fit the tier`);
  return { tier: tier(i), next: tier(i + 1), progress: Math.floor((rating - STEPS[i]) / (goal - STEPS[i]) * 100), rating, solved: get("solved value"), class: get("class value") };
}

if (process.argv[1]?.endsWith("fetch.mjs")) {
  try {
    const r = await fetch(`https://mazassumnida.wtf/api/v2/generate_badge?boj=${handle}`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`${r.status}`);
    writeFileSync(new URL("./solved.json", import.meta.url), JSON.stringify(readBadge(await r.text())) + "\n");
    console.log("solved.ac numbers updated.");
  } catch (e) { console.log(`::warning::solved.ac numbers not updated, keeping the saved ones: ${e.message}`); }
  const token = process.env.GITHUB_TOKEN;
  if (!token) console.log("No GITHUB_TOKEN: keeping the saved numbers.");
  else try {
    const api = async (path, body) => {
      const r = await fetch("https://api.github.com" + path, { method: body ? "POST" : "GET", body: body && JSON.stringify(body),
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "profile-cards" } });
      if (!r.ok) throw new Error(`${r.status} ${path}`);
      return r.json();
    };
    writeFileSync(file, JSON.stringify(await collect(api)));
    console.log("Numbers updated.");
  } catch (e) { console.log(`::warning::GitHub numbers not updated, keeping the saved ones: ${e.message}`); }
}
