import { execFileSync } from 'node:child_process';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  const commit = process.env.GITHUB_SHA ?? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const proxy = process.env.TINYBOS_API_PROXY ? { '/api/v1': process.env.TINYBOS_API_PROXY } : undefined;
  return {
    define: { 'import.meta.env.VITE_BUILD_COMMIT': JSON.stringify(commit) },
    server: { proxy },
    preview: { proxy },
    plugins: [{
      name: 'tinybos-build-version',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ commit }) + '\n' });
      },
    }],
  };
});
