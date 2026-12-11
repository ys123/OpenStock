import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// R53: the user guide has one source, docs/USER_GUIDE.md, read on every request (the image copies it next to
// server.js), so editing the file changes /guide without touching code.

export const GUIDE_PATH = join(process.cwd(), 'docs', 'USER_GUIDE.md');

export async function readGuide(path = GUIDE_PATH): Promise<string> {
    return readFile(path, 'utf8');
}

export { headingsOf, splitAnchor, updatedOf, withoutTitle, type GuideHeading } from '@/lib/guide-parse';
