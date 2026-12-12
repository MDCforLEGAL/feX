#!/usr/bin/env node
/**
 * Print the CHANGELOG section for a release tag.
 *
 * Usage: node scripts/release-notes.mjs v0.1.0
 * The tag "v0.1.0" reads the section "## [0.1.0]".
 * Exits 1 when the section is missing, so a release cannot ship empty notes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

export function versionOf(tag) {
  return String(tag ?? '').trim().replace(/^v/i, '');
}

/** Return the markdown block for one version, or null. */
export function sectionFor(markdown, version) {
  const lines = markdown.split(/\r?\n/);
  const startIndex = lines.findIndex((line) => line.startsWith(`## [${version}]`));
  if (startIndex === -1) return null;
  let endIndex = lines.length;
  for (let index = startIndex + 1; index < lines.length; index += 1) {
    if (lines[index].startsWith('## ')) {
      endIndex = index;
      break;
    }
  }
  return `${lines.slice(startIndex, endIndex).join('\n').trim()}\n`;
}

function main() {
  const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME;
  const version = versionOf(tag);
  if (!version) {
    console.error('Pass a tag, for example: node scripts/release-notes.mjs v0.1.0');
    process.exit(1);
  }
  const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  const section = sectionFor(changelog, version);
  if (!section) {
    console.error(`No CHANGELOG section for version ${version}.`);
    process.exit(1);
  }
  process.stdout.write(section);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
