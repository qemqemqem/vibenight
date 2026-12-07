// Edit access on GitHub. Guests ask with an issue form
// (.github/ISSUE_TEMPLATE/access-request.yml): the phone page links to it,
// prefilled from the phone's profile, and the projector's 🔑 button opens the
// open requests. repoUrl comes from the server's welcome; without one, neither shows.
const LABEL = 'access-request';
const enc = v => encodeURIComponent(v);

export function accessRequestUrl(repoUrl, { name = '', github = '' } = {}) {
  const q = [['template', `${LABEL}.yml`]];
  const who = github || name;
  if (who) q.push(['title', `Edit access: ${who}`]);
  if (github) q.push(['github', github]);   // field ids in the form
  if (name) q.push(['name', name]);
  return `${repoUrl}/issues/new?${q.map(([k, v]) => `${k}=${enc(v)}`).join('&')}`;
}

export function accessListUrl(repoUrl) {
  return `${repoUrl}/issues?q=is%3Aissue+is%3Aopen+label%3A${LABEL}`;
}

// GitHub's public search API (CORS-enabled, no token: 10 searches a minute per IP).
export function accessCountUrl(repoUrl) {
  const repo = new URL(repoUrl).pathname.slice(1);
  return `https://api.github.com/search/issues?q=${enc(`repo:${repo} is:issue is:open label:${LABEL}`)}&per_page=1`;
}
