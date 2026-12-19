// The content of a page between its header and footer, for the snapshot test of the app pages:
// visible text (whitespace normalised), alt texts and ids, each in page order. The app sub-navigation
// is chrome, not content, so it is left out.
const decode = (text) =>
  text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

export function pageContent(html) {
  const body = html
    .slice(html.indexOf('</header>') + '</header>'.length, html.indexOf('<footer'))
    .replace(/<nav class="app-subnav"[\s\S]*?<\/nav>/g, '');
  return {
    text: decode(body.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(),
    alts: [...body.matchAll(/<img\b[^>]*\salt="([^"]+)"/g)].map(([, alt]) => decode(alt)),
    ids: [...body.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id),
  };
}
