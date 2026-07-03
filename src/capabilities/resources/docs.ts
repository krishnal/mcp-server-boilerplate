/**
 * Example resource template: parameterized file reader with a sandbox.
 *
 * Demonstrates:
 *  - URI templates (`{+path}` matches across `/`)
 *  - async resource handlers
 *  - path-traversal protection (never trust URI variables)
 *  - proper -32002 "resource not found" errors
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { JsonRpcError } from '../../core/jsonrpc/errors.js';
import { defineResourceTemplate } from '../../core/registry/define.js';

const MIME_BY_EXTENSION: Record<string, string> = {
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.json': 'application/json',
};

export const docsResourceTemplate = defineResourceTemplate({
  uriTemplate: 'docs://{+path}',
  name: 'project-docs',
  title: 'Project Documentation',
  description: 'Reads documentation files from the configured DOCS_ROOT directory.',
  mimeType: 'text/markdown',
  handler: async (uri, params, ctx) => {
    const root = path.resolve(ctx.config.examples.docsRoot);
    const requested = path.resolve(root, params['path'] ?? '');

    // Sandbox: the resolved path must stay inside DOCS_ROOT.
    const relative = path.relative(root, requested);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      ctx.logger.warn({ uri }, 'blocked path traversal attempt in docs resource');
      throw JsonRpcError.resourceNotFound(uri);
    }

    let text: string;
    try {
      text = await readFile(requested, 'utf8');
    } catch {
      throw JsonRpcError.resourceNotFound(uri);
    }

    return [
      {
        uri,
        mimeType: MIME_BY_EXTENSION[path.extname(requested)] ?? 'text/plain',
        text,
      },
    ];
  },
});
