import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const clientRoot = path.resolve(import.meta.dirname, '..');

describe('Client — Smoke & Route Integrity', () => {
  it('all routes in App.jsx reference existing page modules', () => {
    const appSrc = fs.readFileSync(path.join(clientRoot, 'src/App.jsx'), 'utf8');
    const importMatches = [...appSrc.matchAll(/import\s+\w+\s+from\s+['"](\.\/pages\/[^'"]+)['"]/g)];
    assert.ok(importMatches.length >= 10, 'Expected at least 10 page imports in App.jsx');

    for (const [, relPath] of importMatches) {
      const fullPath = path.join(clientRoot, 'src', relPath);
      assert.ok(fs.existsSync(fullPath), `Missing page file: ${relPath}`);
    }
  });

  it('VoiceAssistant component is mounted in App.jsx', () => {
    const appSrc = fs.readFileSync(path.join(clientRoot, 'src/App.jsx'), 'utf8');
    assert.match(appSrc, /VoiceAssistant/);
  });

  it('production dist/index.html exists after build', () => {
    const distIndex = path.join(clientRoot, 'dist/index.html');
    assert.ok(fs.existsSync(distIndex), 'dist/index.html missing — run npm run build first');
    const html = fs.readFileSync(distIndex, 'utf8');
    assert.match(html, /<div id="root"><\/div>/);
  });
});
