// Fails when React Compiler skips any component or hook. It skips them silently,
// and a skipped component has no memoization at all.
import { transformSync } from '@babel/core';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const roots = ['mobile/coaches/src', 'mobile/clients/src', 'packages/theme/src'];
const skip = new Set(['node_modules', '.expo', 'dist']);

function* tsxFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) { if (!skip.has(entry.name)) yield* tsxFiles(path); }
    else if (entry.name.endsWith('.tsx') && !entry.name.includes('.test.')) yield path;
  }
}

const failures = [];
for (const root of roots) {
  for (const file of tsxFiles(root)) {
    const events = [];
    transformSync(readFileSync(file, 'utf8'), {
      filename: file, babelrc: false, configFile: false,
      presets: [
        [require.resolve('@babel/preset-typescript'), { isTSX: true, allExtensions: true }],
        [require.resolve('@babel/preset-react'), { runtime: 'automatic' }],
      ],
      plugins: [[require.resolve('babel-plugin-react-compiler'), {
        target: '19', panicThreshold: 'none',
        logger: { logEvent: (_file, event) => events.push(event) },
      }]],
    });
    for (const event of events) {
      if (event.kind !== 'CompileError' && event.kind !== 'PipelineError') continue;
      const detail = event.detail ?? {};
      const line = detail.loc?.start?.line ?? detail.options?.loc?.start?.line ?? '?';
      const reason = detail.reason ?? detail.options?.reason ?? event.kind;
      failures.push(`${file}:${line}  ${reason}`);
    }
  }
}

if (failures.length > 0) {
  console.error(`React Compiler skipped ${failures.length} function(s):\n` + failures.join('\n'));
  process.exit(1);
}
console.log('React Compiler compiled every component and hook.');
