// Public GitHub numbers -> profile/github.json. Without a token, or if anything fails, the last numbers are kept.
import { readFileSync, writeFileSync } from "node:fs";
const file = new URL("./github.json", import.meta.url);
const { username: u } = JSON.parse(readFileSync(new URL("./config.json", import.meta.url)));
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

if (process.argv[1]?.endsWith("fetch.mjs")) {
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
