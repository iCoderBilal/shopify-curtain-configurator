import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Returns a function that runs one Admin API operation through Shopify CLI, using the login
 * stored by "shopify store auth". No access token is ever kept in this project.
 */
export function createAdmin(store) {
  if (!/^[a-z0-9-]+\.myshopify\.com$/.test(store ?? '')) {
    console.error('Pass the store domain as the first argument: <store>.myshopify.com');
    process.exit(1);
  }

  const workDir = mkdtempSync(join(tmpdir(), 'curtain-setup-'));
  process.on('exit', () => rmSync(workDir, { recursive: true, force: true }));

  return function admin(query, variables = {}) {
    const queryFile = join(workDir, 'query.graphql');
    const variableFile = join(workDir, 'variables.json');
    const outputFile = join(workDir, 'output.json');
    writeFileSync(queryFile, query);
    writeFileSync(variableFile, JSON.stringify(variables));
    rmSync(outputFile, { force: true });

    const command = [
      'shopify store execute --json --no-color',
      `--store ${store}`,
      `--query-file "${queryFile}"`,
      `--variable-file "${variableFile}"`,
      `--output-file "${outputFile}"`,
      /^\s*mutation\b/.test(query) ? '--allow-mutations' : '',
    ].join(' ');

    // shell: true is needed on Windows, where the CLI is a .cmd shim.
    const run = spawnSync(command, { shell: true, encoding: 'utf8' });
    if (run.status !== 0) throw new Error(`Shopify CLI failed:\n${run.stdout}\n${run.stderr}`);

    const parsed = JSON.parse(readFileSync(outputFile, 'utf8'));
    if (parsed.errors) throw new Error(`GraphQL errors:\n${JSON.stringify(parsed.errors, null, 2)}`);
    const data = parsed.data ?? parsed;

    for (const [name, payload] of Object.entries(data)) {
      if (payload?.userErrors?.length) {
        throw new Error(`${name} was rejected:\n${JSON.stringify(payload.userErrors, null, 2)}`);
      }
    }
    return data;
  };
}
