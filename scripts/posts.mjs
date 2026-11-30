import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import MarkdownIt from 'markdown-it';

const markdown = new MarkdownIt({ html: false });
const postFilename = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)\.(en|zh)\.md$/;

export async function readPosts(directory) {
  const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const posts = new Map();
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const match = postFilename.exec(entry.name);
    if (!match) throw new Error(`Use YYYY-MM-DD-slug.en.md or YYYY-MM-DD-slug.zh.md: ${entry.name}`);
    const [, date, slug, language] = match;
    const timestamp = Date.parse(date);
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date) {
      throw new Error(`Invalid post date in ${entry.name}`);
    }
    const source = (await readFile(path.join(directory, entry.name), 'utf8')).trim();
    const [firstLine, ...lines] = source.split(/\r?\n/);
    const title = /^#\s+(.+?)\s*$/.exec(firstLine)?.[1].trim();
    const body = lines.join('\n').trim();
    if (!title || !body) throw new Error(`Start ${entry.name} with "# Title", followed by the post body.`);
    const id = `post-${date}-${slug}`;
    const post = posts.get(id) ?? { id, date };
    post[language] = { title, html: markdown.render(body) };
    posts.set(id, post);
  }
  return [...posts.values()].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}
