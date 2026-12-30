// The link under a fact: "Source: Wikipedia". Used by phone pages (through padkit.js)
// and, for the names of the sites, by the server.

const NAMES = { 'wikipedia.org': 'Wikipedia', 'wikimedia.org': 'Wikimedia' };

/** What to call the site a link goes to: "Wikipedia", "npr.org". */
export function siteOf(url) {
  const host = new URL(url).hostname.replace(/^www\./, '');
  const known = Object.keys(NAMES).find(k => host === k || host.endsWith(`.${k}`));
  return known ? NAMES[known] : host;
}

/** [{ url, site }] for a fact's links. A second page on the same site gets a number. */
export function namedLinks(urls) {
  const seen = {};
  return urls.map(url => {
    const site = siteOf(url), n = seen[site] = (seen[site] ?? 0) + 1;
    return { url, site: n > 1 ? `${site} (${n})` : site };
  });
}

/** An element saying "Source: Wikipedia", for a fact's one link or list of them. It opens beside the game. */
export function sourceLink(urls) {
  const links = namedLinks([urls].flat());
  const line = document.createElement('div');
  line.className = 'vn-source';
  line.append(links.length > 1 ? 'Sources: ' : 'Source: ');
  links.forEach(({ url, site }, i) => {
    const a = document.createElement('a');
    Object.assign(a, { href: url, target: '_blank', rel: 'noopener', textContent: site });
    if (i) line.append(', ');
    line.append(a);
  });
  return line;
}
