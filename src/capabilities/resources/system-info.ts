/**
 * Example resource: a fixed-URI, JSON, subscribable resource.
 *
 * Business logic can push change notifications to subscribers with
 * `appContext.notifyResourceUpdated('system://info')`.
 */
import os from 'node:os';
import { defineResource } from '../../core/registry/define.js';

export const systemInfoResource = defineResource({
  uri: 'system://info',
  name: 'system-info',
  title: 'System Information',
  description: 'Runtime information about the server process and host.',
  mimeType: 'application/json',
  subscribable: true,
  handler: (uri) => [
    {
      uri,
      mimeType: 'application/json',
      text: JSON.stringify(
        {
          node: process.version,
          platform: process.platform,
          arch: process.arch,
          hostname: os.hostname(),
          uptimeSeconds: Math.round(process.uptime()),
          memory: process.memoryUsage.rss(),
        },
        null,
        2,
      ),
    },
  ],
});
