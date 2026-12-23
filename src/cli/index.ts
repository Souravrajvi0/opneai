#!/usr/bin/env node
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createMockServer } from '../transport/server.js';
import { createMockAI } from '../core/engine.js';
import { openaiAdapter } from '../providers/openai/index.js';
import { listFixtures, validateFixture } from '../recording/fixtures.js';
import { createRequire } from 'node:module';
const packageInfo = createRequire(import.meta.url)('../../package.json') as {
  name: string;
  version: string;
};
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flag = (name: string, fallback: string): string => {
    const i = args.indexOf(name);
    if (i < 0) return fallback;
    const value = args[i + 1];
    if (!value || value.startsWith('--'))
      throw new Error(`Missing value for ${name}`);
    return value;
  };
  const dir = resolve(flag('--fixtures', './fixtures'));
  switch (args[0]) {
    case 'init': {
      await mkdir(dir, { recursive: true });
      const files: Record<string, string> = {
        'mockmind.config.json':
          JSON.stringify(
            { response: { content: 'Hello from MockMind!' } },
            null,
            2,
          ) + '\n',
        'mockmind.example.mjs': `import { createMockAI } from '${packageInfo.name}';\nimport OpenAI from 'openai';\nconst mock = createMockAI();\nmock.reply('Hello', 'Hello from MockMind!');\nconst client = new OpenAI({ apiKey: 'mock-key', fetch: mock.fetch });\ntry { console.log(await client.chat.completions.create({ model: 'gpt-4o', messages: [{ role: 'user', content: 'Hello' }] })); } finally { mock.stop(); }\n`,
        'mockmind.test.mjs': `import { test } from 'node:test';\nimport { createMockAI } from '${packageInfo.name}';\ntest('mocks AI', async () => {\n  const mock = createMockAI();\n  mock.reply('Hello', 'Hi!');\n  try {\n    await mock.fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello' }] }) });\n    mock.assert.calledTimes(1);\n  } finally { mock.stop(); }\n});\n`,
      };
      for (const [name, content] of Object.entries(files)) {
        try {
          await writeFile(resolve(name), content, { flag: 'wx' });
          console.log(`Created ${name}`);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'EEXIST')
            console.log(`Kept existing ${name}`);
          else throw error;
        }
      }
      console.log(`Fixtures: ${dir}`);
      break;
    }
    case 'serve': {
      const port = Number(flag('--port', '4000'));
      if (!Number.isInteger(port) || port < 0 || port > 65535)
        throw new Error('Invalid port');
      const configPath = resolve(flag('--config', './mockmind.config.json'));
      let config: { response?: unknown } = {};
      try {
        config = JSON.parse(await readFile(configPath, 'utf8'));
      } catch (error) {
        if (
          (error as NodeJS.ErrnoException).code !== 'ENOENT' ||
          args.includes('--config')
        )
          throw error;
      }
      const mock = createMockAI({
        endpoints: [
          { baseURL: 'http://mockmind.local/v1', adapter: openaiAdapter },
        ],
      });
      if (config.response !== undefined) {
        if (
          !config.response ||
          typeof config.response !== 'object' ||
          Array.isArray(config.response)
        )
          throw new Error('config.response must be a response object');
        mock.fallback(config.response);
      }
      const local = await createMockServer({ port, mock });
      console.log(`MockMind listening on ${local.url}`);
      const close = () => {
        void local.close().catch((error) => {
          console.error(String(error));
          process.exitCode = 1;
        });
      };
      process.once('SIGINT', close);
      process.once('SIGTERM', close);
      break;
    }
    case 'fixtures': {
      if (!['list', 'validate'].includes(args[1] ?? ''))
        throw new Error('Use fixtures list or fixtures validate');
      const names = await listFixtures(dir);
      for (const name of names) {
        if (args[1] === 'validate') {
          const fixture: unknown = JSON.parse(
            await readFile(join(dir, name), 'utf8'),
          );
          validateFixture(fixture);
        }
        console.log(name);
      }
      console.log(
        `${names.length} fixtures${args[1] === 'validate' ? ' validated' : ''}`,
      );
      break;
    }
    case 'doctor': {
      if (Number(process.versions.node.split('.')[0]) < 20)
        throw new Error('Node.js 20+ required');
      const mock = createMockAI();
      mock.reply('ping', 'pong');
      try {
        const result = await mock.fetch(
          'https://api.openai.com/v1/chat/completions',
          {
            method: 'POST',
            body: JSON.stringify({
              messages: [{ role: 'user', content: 'ping' }],
            }),
          },
        );
        if (result.status !== 200) throw new Error('Self-test failed');
        await result.text();
      } finally {
        mock.stop();
      }
      console.log(
        `${packageInfo.name} ${packageInfo.version}: Node ${process.versions.node}; offline transport OK`,
      );
      break;
    }
    case '--help':
    case '-h':
    case undefined:
      console.log(
        'MockMind: init | serve [--port 4000] [--config file] | fixtures list|validate [--fixtures dir] | doctor',
      );
      break;
    default:
      throw new Error(`Unknown command: ${args[0]}`);
  }
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
