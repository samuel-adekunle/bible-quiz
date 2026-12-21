#!/usr/bin/env bun
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { Question } from '../lib/game';

export const DEFAULT_INPUT_FILE = path.join(import.meta.dir, 'raw_questions.json');
export const DEFAULT_OUTPUT_FILE = path.join(import.meta.dir, 'questions.json');
export const DEFAULT_BATCH_SIZE = 20;
export const DEFAULT_DELAY_MS = 2000;
export const DEFAULT_MODEL = 'gemini-4-hydrogen';

export interface RawQuestion {
  question: string;
  answer: string | number;
  reference: string;
  categories?: string[];
}

export interface McqQuestion extends Question {
  question: string;
  source: string;
  options: [string, string, string, string];
  answer: 0 | 1 | 2 | 3;
  categories?: string[];
}

export interface GeminiInteractionResponse {
  output_text?: string | undefined;
}

export interface GeminiClient {
  interactions: {
    create(params: {
      model: string;
      input: string;
      store: boolean;
      response_format: {
        type: 'text';
        mime_type: 'application/json';
        schema: Record<string, unknown>;
      };
    }): Promise<GeminiInteractionResponse>;
  };
}

export interface ConvertQuestionsOptions {
  inputFile?: string;
  outputFile?: string;
  batchSize?: number;
  delayMs?: number;
  model?: string;
  client: GeminiClient;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
  warn?: (message: string) => void;
  error?: (message: string) => void;
}

export interface ConvertQuestionsResult {
  totalInput: number;
  totalConverted: number;
  failedBatches: number;
  outputFile: string;
  questions: McqQuestion[];
}

export const MCQ_BATCH_JSON_SCHEMA: Record<string, unknown> = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      question: {
        type: 'string',
        description: 'The original trivia question text unchanged.',
      },
      source: {
        type: 'string',
        description: "Scripture reference mapped from the input 'reference' field.",
      },
      options: {
        type: 'array',
        description: 'Exactly 4 shuffled answer choices containing the correct answer and 3 distractors.',
        items: { type: 'string' },
        minItems: 4,
        maxItems: 4,
      },
      answer: {
        type: 'integer',
        description: '0-based index of the correct answer in options.',
        minimum: 0,
        maximum: 3,
      },
      categories: {
        type: 'array',
        description: 'Optional trivia categories preserved from the input.',
        items: { type: 'string' },
      },
    },
    required: ['question', 'source', 'options', 'answer'],
    additionalProperties: false,
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function validateRawQuestion(value: unknown, index: number): RawQuestion {
  if (!isRecord(value)) {
    throw new Error(`Raw question at index ${index} must be an object`);
  }
  if (!isNonEmptyString(value.question)) {
    throw new Error(`Raw question at index ${index} is missing a non-empty 'question' string`);
  }
  if (!isNonEmptyString(value.reference)) {
    throw new Error(`Raw question at index ${index} is missing a non-empty 'reference' string`);
  }
  const answer = value.answer;
  const validAnswer =
    isNonEmptyString(answer) || (typeof answer === 'number' && Number.isFinite(answer));
  if (!validAnswer) {
    throw new Error(`Raw question at index ${index} must have a string or finite number 'answer'`);
  }
  if (value.categories !== undefined && !isStringArray(value.categories)) {
    throw new Error(`Raw question at index ${index} must have a string[] 'categories' field`);
  }

  const parsed: RawQuestion = {
    question: value.question,
    answer,
    reference: value.reference,
  };
  if (value.categories !== undefined) {
    parsed.categories = value.categories;
  }
  return parsed;
}

export function validateRawQuestions(data: unknown): RawQuestion[] {
  if (!Array.isArray(data)) {
    throw new Error('Input JSON must be an array of raw questions');
  }
  return data.map((item, index) => validateRawQuestion(item, index));
}

export function validateMcqQuestion(value: unknown, index: number): McqQuestion {
  if (!isRecord(value)) {
    throw new Error(`MCQ question at index ${index} must be an object`);
  }
  if (!isNonEmptyString(value.question)) {
    throw new Error(`MCQ question at index ${index} is missing a non-empty 'question' string`);
  }
  if (!isNonEmptyString(value.source)) {
    throw new Error(`MCQ question at index ${index} is missing a non-empty 'source' string`);
  }
  if (!Array.isArray(value.options) || value.options.length !== 4) {
    throw new Error(`MCQ question at index ${index} must have exactly 4 'options'`);
  }
  if (!value.options.every(isNonEmptyString)) {
    throw new Error(`MCQ question at index ${index} must have 4 non-empty string 'options'`);
  }
  const normalizedOptions = value.options.map((opt) => opt.trim().toLowerCase());
  if (new Set(normalizedOptions).size !== 4) {
    throw new Error(`MCQ question at index ${index} contains duplicate 'options'`);
  }
  if (
    typeof value.answer !== 'number' ||
    !Number.isInteger(value.answer) ||
    value.answer < 0 ||
    value.answer > 3
  ) {
    throw new Error(`MCQ question at index ${index} must have an integer 'answer' in [0, 3]`);
  }
  if (value.categories !== undefined && !isStringArray(value.categories)) {
    throw new Error(`MCQ question at index ${index} must have a string[] 'categories' field`);
  }

  const [opt0, opt1, opt2, opt3] = value.options as [string, string, string, string];
  const parsed: McqQuestion = {
    question: value.question,
    source: value.source,
    options: [opt0, opt1, opt2, opt3],
    answer: value.answer as 0 | 1 | 2 | 3,
  };
  if (value.categories !== undefined) {
    parsed.categories = value.categories;
  }
  return parsed;
}

export function parseMcqBatchResponse(rawText: string): McqQuestion[] {
  const parsed: unknown = JSON.parse(rawText);
  let items: unknown[];
  if (Array.isArray(parsed)) {
    items = parsed;
  } else if (isRecord(parsed) && Array.isArray(parsed.questions)) {
    items = parsed.questions;
  } else {
    throw new Error("Expected a JSON array or an object with a 'questions' array");
  }
  return items.map((item, index) => validateMcqQuestion(item, index));
}

export function chunkBatches<T>(items: readonly T[], batchSize: number): T[][] {
  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new RangeError(`batchSize must be a positive integer, received ${batchSize}`);
  }
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    batches.push(items.slice(i, i + batchSize));
  }
  return batches;
}

export function buildPrompt(batch: readonly RawQuestion[]): string {
  return (
    'You are an expert in Bible trivia. Convert the following questions into a multiple-choice format.\n' +
    'For each question:\n' +
    "1. Keep the original 'question' text exactly as provided.\n" +
    "2. Map the 'reference' field from the input to a 'source' field in the output.\n" +
    "3. Generate 3 highly plausible but incorrect distractors based on the correct 'answer'.\n" +
    "4. Combine the correct answer and the 3 distractors into an 'options' array of 4 strings, and shuffle them.\n" +
    "5. Set the 'answer' field to the 0-based index of the correct answer in the 'options' array.\n\n" +
    'You MUST output ONLY a JSON array of these objects. Do not wrap it in markdown block quotes (```json ... ```).\n\n' +
    `Input data:\n${JSON.stringify(batch, null, 2)}`
  );
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;
  try {
    await Bun.write(tmpPath, content);
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    fs.rmSync(tmpPath, { force: true });
    throw err;
  }
}

export async function convertQuestions(
  options: ConvertQuestionsOptions,
): Promise<ConvertQuestionsResult> {
  const inputFile = options.inputFile ?? DEFAULT_INPUT_FILE;
  const outputFile = options.outputFile ?? DEFAULT_OUTPUT_FILE;
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const delayMs = options.delayMs ?? DEFAULT_DELAY_MS;
  const model = options.model ?? DEFAULT_MODEL;
  const sleep = options.sleep ?? defaultSleep;
  const log = options.log ?? console.log;
  const warn = options.warn ?? console.warn;
  const logError = options.error ?? console.error;

  const file = Bun.file(inputFile);
  if (!(await file.exists())) {
    throw new Error(`Could not find ${inputFile}`);
  }

  const rawData = validateRawQuestions(await file.json());
  log(`Loaded ${rawData.length} questions from ${inputFile}`);

  const batches = chunkBatches(rawData, batchSize);
  const allMcqs: McqQuestion[] = [];
  let failedBatches = 0;

  for (let index = 0; index < batches.length; index++) {
    const batch = batches[index];
    if (!batch) {
      continue;
    }
    const batchNum = index + 1;
    log(`Processing batch ${batchNum} of ${batches.length}...`);

    let rawResponseText: string | undefined;
    try {
      // @google/genai interactions.create uses its built-in attempt-count-backoff (maxRetries: 4)
      // because this loop does not wrap calls in an outer retry handler.
      const response = await options.client.interactions.create({
        model,
        input: buildPrompt(batch),
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: MCQ_BATCH_JSON_SCHEMA,
        },
      });
      rawResponseText = response.output_text;
      if (!isNonEmptyString(rawResponseText)) {
        warn(`Warning: Empty response text in batch ${batchNum}`);
        failedBatches += 1;
        continue;
      }

      const batchResult = parseMcqBatchResponse(rawResponseText);
      if (batchResult.length !== batch.length) {
        failedBatches += 1;
        logError(
          `Error processing batch ${batchNum}: expected ${batch.length} questions, received ${batchResult.length}`,
        );
        logError(`Raw response text: ${rawResponseText}`);
        continue;
      }
      allMcqs.push(...batchResult);

      if (index < batches.length - 1 && delayMs > 0) {
        await sleep(delayMs);
      }
    } catch (err) {
      failedBatches += 1;
      const message = err instanceof Error ? err.message : String(err);
      logError(`Error processing batch ${batchNum}: ${message}`);
      if (rawResponseText !== undefined) {
        logError(`Raw response text: ${rawResponseText}`);
      }
    }
  }

  if (failedBatches > 0 && allMcqs.length === 0) {
    logError(`No questions converted and ${failedBatches} batch(es) failed; leaving ${outputFile} unchanged.`);
    return {
      totalInput: rawData.length,
      totalConverted: 0,
      failedBatches,
      outputFile,
      questions: allMcqs,
    };
  }

  await writeFileAtomic(outputFile, `${JSON.stringify(allMcqs, null, 2)}\n`);
  log(`\nSuccessfully converted ${allMcqs.length} questions.`);
  log(`Saved to ${outputFile}`);

  return {
    totalInput: rawData.length,
    totalConverted: allMcqs.length,
    failedBatches,
    outputFile,
    questions: allMcqs,
  };
}

export async function main(
  env: Readonly<Record<string, string | undefined>> = process.env,
  clientFactory: (apiKey: string) => GeminiClient = (apiKey) => new GoogleGenAI({ apiKey }),
): Promise<number> {
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    console.error('Error: GEMINI_API_KEY environment variable not set.');
    console.error('Usage: GEMINI_API_KEY=your_key bun run src/data/generate_mcq.ts');
    return 1;
  }

  try {
    const client = clientFactory(apiKey);
    const result = await convertQuestions({ client });
    return result.failedBatches > 0 ? 1 : 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${message}`);
    return 1;
  }
}

if (import.meta.main) {
  process.exitCode = await main();
}
