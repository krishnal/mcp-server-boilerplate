/**
 * Capability manifest — THE plug-in point for new functionality.
 *
 * To add a capability:
 *   1. create a module under tools/, resources/ or prompts/
 *      (schema + handler; see the examples),
 *   2. register it here.
 * Nothing else changes: `tools/list` & friends, JSON Schema generation,
 * validation, auth scopes, metrics and tracing all light up automatically.
 *
 * For larger servers, split domains into their own manifest functions
 * (e.g. `registerBillingCapabilities`) and compose them here or per
 * deployment via `createAppContext({ registerCapabilities })`.
 */
import type { CapabilityRegistry } from '../core/registry/capability-registry.js';
import { codeReviewPrompt } from './prompts/code-review.js';
import { docsResourceTemplate } from './resources/docs.js';
import { systemInfoResource } from './resources/system-info.js';
import { calculatorTool } from './tools/calculator.js';
import { fetchUrlTool } from './tools/fetch-url.js';

export function registerAllCapabilities(registry: CapabilityRegistry): void {
  registry
    .registerTool(calculatorTool)
    .registerTool(fetchUrlTool)
    .registerResource(systemInfoResource)
    .registerResourceTemplate(docsResourceTemplate)
    .registerPrompt(codeReviewPrompt);
}
