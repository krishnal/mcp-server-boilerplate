import { afterEach, describe, expect, it } from 'vitest';
import type { AppContext } from '../../src/core/container.js';
import { JsonRpcErrorCodes, McpErrorCodes } from '../../src/core/jsonrpc/errors.js';
import type { CallToolResult } from '../../src/core/protocol/types.js';
import { createTestApp, McpTestClient } from '../helpers/mcp-test-client.js';

const apps: AppContext[] = [];
function app(...args: Parameters<typeof createTestApp>): AppContext {
  const created = createTestApp(...args);
  apps.push(created);
  return created;
}
afterEach(() => {
  while (apps.length > 0) apps.pop()?.dispose();
});

async function readyClient(context: AppContext): Promise<McpTestClient> {
  const client = new McpTestClient(context);
  await client.initialize();
  return client;
}

describe('calculator tool', () => {
  it('returns text and validated structured content', async () => {
    const client = await readyClient(app());
    const result = await client.request<CallToolResult>('tools/call', {
      name: 'calculator',
      arguments: { operation: 'add', a: 2, b: 3 },
    });
    expect(result.structuredContent).toEqual({ result: 5 });
    expect(result.content[0]).toEqual({ type: 'text', text: '2 add 3 = 5' });
    expect(result.isError).toBeUndefined();
  });

  it('reports business errors as isError results, not protocol errors', async () => {
    const client = await readyClient(app());
    const result = await client.request<CallToolResult>('tools/call', {
      name: 'calculator',
      arguments: { operation: 'divide', a: 1, b: 0 },
    });
    expect(result.isError).toBe(true);
  });

  it('rejects invalid arguments with -32602', async () => {
    const client = await readyClient(app());
    const error = await client.requestExpectError('tools/call', {
      name: 'calculator',
      arguments: { operation: 'modulo', a: 1, b: 2 },
    });
    expect(error.code).toBe(JsonRpcErrorCodes.InvalidParams);
  });

  it('appears in tools/list with its JSON Schema', async () => {
    const client = await readyClient(app());
    const { tools } = await client.request<{ tools: Array<{ name: string; inputSchema: any }> }>(
      'tools/list',
    );
    const calculator = tools.find((t) => t.name === 'calculator');
    expect(calculator?.inputSchema.properties.operation.enum).toEqual([
      'add',
      'subtract',
      'multiply',
      'divide',
    ]);
  });
});

describe('fetch_url tool (async example)', () => {
  it('refuses hosts outside the allowlist (deny-by-default SSRF guard)', async () => {
    const client = await readyClient(app());
    const result = await client.request<CallToolResult>('tools/call', {
      name: 'fetch_url',
      arguments: { url: 'https://internal.corp/secrets' },
    });
    expect(result.isError).toBe(true);
    expect((result.content[0] as { text: string }).text).toMatch(/allowlist/);
  });

  it('enforces requiredScopes with -32003 for under-scoped principals', async () => {
    const context = app();
    const client = new McpTestClient(context, {
      authenticated: true,
      subject: 'limited',
      scopes: ['something:else'],
    });
    await client.initialize();
    const error = await client.requestExpectError('tools/call', {
      name: 'fetch_url',
      arguments: { url: 'https://example.com/' },
    });
    expect(error.code).toBe(McpErrorCodes.Forbidden);
  });
});

describe('resources', () => {
  it('lists direct resources and templates separately', async () => {
    const client = await readyClient(app());
    const { resources } = await client.request<{ resources: Array<{ uri: string }> }>(
      'resources/list',
    );
    expect(resources.map((r) => r.uri)).toContain('system://info');

    const { resourceTemplates } = await client.request<{
      resourceTemplates: Array<{ uriTemplate: string }>;
    }>('resources/templates/list');
    expect(resourceTemplates.map((t) => t.uriTemplate)).toContain('docs://{+path}');
  });

  it('reads a JSON resource', async () => {
    const client = await readyClient(app());
    const { contents } = await client.request<{ contents: Array<{ text: string }> }>(
      'resources/read',
      { uri: 'system://info' },
    );
    expect(JSON.parse(contents[0]!.text)).toMatchObject({ node: process.version });
  });

  it('reads files through the docs template', async () => {
    const client = await readyClient(app());
    const { contents } = await client.request<{
      contents: Array<{ text: string; mimeType: string }>;
    }>('resources/read', { uri: 'docs://example.md' });
    expect(contents[0]!.text).toContain('Example Document');
    expect(contents[0]!.mimeType).toBe('text/markdown');
  });

  it('blocks path traversal with -32002', async () => {
    const client = await readyClient(app());
    const error = await client.requestExpectError('resources/read', {
      uri: 'docs://../package.json',
    });
    expect(error.code).toBe(McpErrorCodes.ResourceNotFound);
  });

  it('returns -32002 for unknown URIs', async () => {
    const client = await readyClient(app());
    const error = await client.requestExpectError('resources/read', { uri: 'nope://missing' });
    expect(error.code).toBe(McpErrorCodes.ResourceNotFound);
  });

  it('delivers notifications/resources/updated to subscribers', async () => {
    const context = app();
    const client = await readyClient(context);
    const received: unknown[] = [];
    client.session.setSender((n) => void received.push(n));

    await client.request('resources/subscribe', { uri: 'system://info' });
    await context.notifyResourceUpdated('system://info');

    expect(received).toContainEqual({
      jsonrpc: '2.0',
      method: 'notifications/resources/updated',
      params: { uri: 'system://info' },
    });

    await client.request('resources/unsubscribe', { uri: 'system://info' });
    await context.notifyResourceUpdated('system://info');
    expect(received).toHaveLength(1);
  });
});

describe('prompts', () => {
  it('lists prompts with arguments derived from the Zod schema', async () => {
    const client = await readyClient(app());
    const { prompts } = await client.request<{
      prompts: Array<{ name: string; arguments: Array<{ name: string; required?: boolean }> }>;
    }>('prompts/list');
    const prompt = prompts.find((p) => p.name === 'code_review');
    expect(prompt?.arguments).toContainEqual(
      expect.objectContaining({ name: 'language', required: true }),
    );
    expect(prompt?.arguments).toContainEqual(expect.objectContaining({ name: 'focus' }));
  });

  it('renders prompt messages from arguments', async () => {
    const client = await readyClient(app());
    const result = await client.request<{ messages: Array<{ content: { text: string } }> }>(
      'prompts/get',
      { name: 'code_review', arguments: { language: 'python', code: 'print(1)' } },
    );
    expect(result.messages[0]!.content.text).toContain('python');
  });

  it('rejects missing required arguments with -32602', async () => {
    const client = await readyClient(app());
    const error = await client.requestExpectError('prompts/get', {
      name: 'code_review',
      arguments: { language: 'python' },
    });
    expect(error.code).toBe(JsonRpcErrorCodes.InvalidParams);
  });
});

describe('logging/setLevel', () => {
  it('gates mcpLog output by the client-selected level', async () => {
    const client = await readyClient(app({ FETCH_TOOL_ALLOWED_HOSTS: '' }));
    const received: Array<{ method: string }> = [];
    client.session.setSender((n) => void received.push(n as { method: string }));

    // No level set → nothing is sent even by handlers calling mcpLog.
    await client.request('tools/call', {
      name: 'fetch_url',
      arguments: { url: 'https://blocked.example/' },
    });
    expect(received.filter((n) => n.method === 'notifications/message')).toHaveLength(0);

    await client.request('logging/setLevel', { level: 'debug' });
    expect(client.session.loggingLevel).toBe('debug');
  });
});
