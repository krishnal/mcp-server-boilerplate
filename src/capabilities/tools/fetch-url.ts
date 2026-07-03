/**
 * Example tool #2: async, I/O-bound, security-conscious.
 *
 * Demonstrates:
 *  - async handlers with external I/O (undici)
 *  - cancellation/timeout via `ctx.signal`
 *  - progress reporting (`ctx.reportProgress`)
 *  - MCP client logging (`ctx.mcpLog`)
 *  - per-capability authorization (`requiredScopes`)
 *  - SSRF hardening: host allowlist from configuration, deny-by-default
 */
import { request } from 'undici';
import { z } from 'zod';
import { defineTool } from '../../core/registry/define.js';

const inputSchema = z.object({
  url: z.url().describe('The http(s) URL to fetch'),
  maxBytes: z
    .number()
    .int()
    .positive()
    .max(1_000_000)
    .default(65_536)
    .describe('Maximum number of response bytes to return'),
});

export const fetchUrlTool = defineTool({
  name: 'fetch_url',
  title: 'Fetch URL',
  description:
    'Fetches the body of an allowlisted http(s) URL and returns it as text (truncated to maxBytes).',
  inputSchema,
  annotations: { readOnlyHint: true, openWorldHint: true },
  requiredScopes: ['tools:fetch'],
  handler: async ({ url, maxBytes }, ctx) => {
    const target = new URL(url);
    const allowedHosts = ctx.config.examples.fetchAllowedHosts;

    // Deny-by-default SSRF guard. NOTE: for hostile environments also pin
    // DNS answers / block private ranges at the network layer.
    if (target.protocol !== 'http:' && target.protocol !== 'https:') {
      return {
        content: [{ type: 'text', text: `Unsupported protocol: ${target.protocol}` }],
        isError: true,
      };
    }
    if (!allowedHosts.includes(target.hostname)) {
      return {
        content: [
          {
            type: 'text',
            text: `Host "${target.hostname}" is not in the allowlist. Configure FETCH_TOOL_ALLOWED_HOSTS to enable it.`,
          },
        ],
        isError: true,
      };
    }

    await ctx.reportProgress(0, 1, `Fetching ${target.hostname}...`);
    await ctx.mcpLog('info', { url: target.href }, 'fetch_url');

    // Redirects are deliberately NOT followed: a redirect to an internal host
    // is the classic SSRF allowlist bypass.
    const response = await request(target, {
      method: 'GET',
      headersTimeout: 5_000,
      bodyTimeout: 10_000,
      signal: ctx.signal, // honors client cancellation & server timeout
    });

    if (response.statusCode >= 400) {
      return {
        content: [{ type: 'text', text: `Upstream returned HTTP ${response.statusCode}` }],
        isError: true,
      };
    }

    const body = Buffer.from(await response.body.arrayBuffer());
    const truncated = body.length > maxBytes;
    const text = body.subarray(0, maxBytes).toString('utf8');

    await ctx.reportProgress(1, 1, 'Done');

    return {
      content: [
        {
          type: 'text',
          text: truncated ? `${text}\n\n[truncated at ${maxBytes} bytes]` : text,
        },
      ],
    };
  },
});
