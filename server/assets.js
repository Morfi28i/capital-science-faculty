// The stylesheet is written as ordered files in styles/ and served as one /style.css. The order is the cascade.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export async function siteStyle(root) {
  const dir = path.join(root, 'styles'),
    files = (await readdir(dir)).filter((name) => name.endsWith('.css')).sort();
  return (await Promise.all(files.map((name) => readFile(path.join(dir, name), 'utf8')))).join('\n');
}
