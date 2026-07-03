/**
 * Example tool #1: synchronous, pure, with structured output.
 *
 * Demonstrates the full declarative surface: Zod input/output schemas,
 * annotations, and the business-error convention (`isError: true` results
 * instead of thrown protocol errors — the LLM sees the message and adapts).
 */
import { z } from 'zod';
import { defineTool } from '../../core/registry/define.js';

const inputSchema = z.object({
  operation: z
    .enum(['add', 'subtract', 'multiply', 'divide'])
    .describe('Arithmetic operation to perform'),
  a: z.number().describe('First operand'),
  b: z.number().describe('Second operand'),
});

const outputSchema = z.object({
  result: z.number().describe('Result of the calculation'),
});

export const calculatorTool = defineTool({
  name: 'calculator',
  title: 'Calculator',
  description: 'Performs basic arithmetic (add, subtract, multiply, divide) on two numbers.',
  inputSchema,
  outputSchema,
  annotations: { readOnlyHint: true, idempotentHint: true },
  handler: ({ operation, a, b }) => {
    if (operation === 'divide' && b === 0) {
      return {
        content: [{ type: 'text', text: 'Cannot divide by zero' }],
        isError: true,
      };
    }

    const result = {
      add: a + b,
      subtract: a - b,
      multiply: a * b,
      divide: a / b,
    }[operation];

    return {
      content: [{ type: 'text', text: `${a} ${operation} ${b} = ${result}` }],
      structuredContent: { result },
    };
  },
});
