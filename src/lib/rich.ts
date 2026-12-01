import { url } from './url';

// Light formatting for copy edited in the admin: the text is HTML-escaped,
// then [link text](https://…), **bold** and *italic* are turned into markup.
// Nothing else passes through, so edited copy can't inject HTML.
const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function rich(text = ''): string {
  return escape(text)
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:|tel:|\/|#)[^\s)]*)\)/g, (_, label, href) => {
      const external = /^https?:/.test(href);
      const target = external ? ' target="_blank" rel="noopener"' : '';
      return `<a href="${href.startsWith('/') ? url(href) : href}"${target}>${label}</a>`;
    })
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, '$1<em>$2</em>');
}
