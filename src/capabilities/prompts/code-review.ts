/**
 * Example prompt: typed arguments projected into the MCP `arguments` list.
 * Optionality and `.describe()` text flow into `prompts/list` automatically.
 */
import { z } from 'zod';
import { definePrompt } from '../../core/registry/define.js';

export const codeReviewPrompt = definePrompt({
  name: 'code_review',
  title: 'Code Review',
  description: 'Generates a focused code-review request for a snippet of code.',
  argumentsSchema: z.object({
    language: z.string().describe('Programming language of the code'),
    code: z.string().describe('The code to review'),
    focus: z
      .string()
      .optional()
      .describe('Optional focus area, e.g. "security" or "performance"'),
  }),
  handler: ({ language, code, focus }) => ({
    description: 'Code review request',
    messages: [
      {
        role: 'user',
        content: {
          type: 'text',
          text: [
            `Please review the following ${language} code.`,
            focus ? `Focus on: ${focus}.` : 'Cover correctness, clarity, and safety.',
            '',
            '```' + language,
            code,
            '```',
          ].join('\n'),
        },
      },
    ],
  }),
});
