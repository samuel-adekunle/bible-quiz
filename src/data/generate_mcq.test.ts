import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  buildPrompt,
  chunkBatches,
  convertQuestions,
  DEFAULT_INPUT_FILE,
  DEFAULT_MODEL,
  DEFAULT_OUTPUT_FILE,
  main,
  MCQ_BATCH_JSON_SCHEMA,
  parseMcqBatchResponse,
  validateMcqQuestion,
  validateRawQuestions,
  type GeminiClient,
  type RawQuestion,
} from './generate_mcq';

const sampleRaw: RawQuestion[] = [
  {
    question: 'When Samson killed 1000 Philistines at Lehi what weapon did he use?',
    answer: 'Jawbone of an ass',
    reference: 'Judges 15:15',
    categories: ['old_testament', 'judges'],
  },
  {
    question: 'How old (years) was David when he was anointed King of Israel?',
    answer: 30,
    reference: '2 Samuel 5:4',
  },
];

const validMcqItem = {
  question: 'When Samson killed 1000 Philistines at Lehi what weapon did he use?',
  source: 'Judges 15:15',
  options: ['A bronze spear', 'Jawbone of an ass', 'A wooden club', 'A sling and stone'],
  answer: 1,
};

describe('validateRawQuestions', () => {
  test('accepts string and numeric answers with optional categories', () => {
    expect(validateRawQuestions(sampleRaw)).toEqual(sampleRaw);
  });

  test('validates the real raw_questions.json bank', async () => {
    const data: unknown = await Bun.file(new URL('./raw_questions.json', import.meta.url)).json();
    const parsed = validateRawQuestions(data);
    expect(parsed.length).toBeGreaterThan(0);
  });

  test('rejects non-array or malformed entries', () => {
    expect(() => validateRawQuestions({})).toThrow('Input JSON must be an array');
    expect(() =>
      validateRawQuestions([{ question: '', answer: 'A', reference: 'Gen 1:1' }]),
    ).toThrow("missing a non-empty 'question' string");
    expect(() =>
      validateRawQuestions([{ question: 'Q?', answer: 'A', reference: '' }]),
    ).toThrow("missing a non-empty 'reference' string");
    expect(() =>
      validateRawQuestions([{ question: 'Q?', answer: Number.NaN, reference: 'Gen 1:1' }]),
    ).toThrow("string or finite number 'answer'");
    expect(() =>
      validateRawQuestions([
        { question: 'Q?', answer: 'A', reference: 'Gen 1:1', categories: [1] },
      ]),
    ).toThrow("string[] 'categories'");
  });
});

describe('validateMcqQuestion & parseMcqBatchResponse', () => {
  test('accepts valid top-level array and wrapped questions object', () => {
    expect(parseMcqBatchResponse(JSON.stringify([validMcqItem]))).toEqual([
      {
        ...validMcqItem,
        options: [
          'A bronze spear',
          'Jawbone of an ass',
          'A wooden club',
          'A sling and stone',
        ],
        answer: 1,
      },
    ]);

    const withCategories = { ...validMcqItem, categories: ['old_testament'] };
    expect(parseMcqBatchResponse(JSON.stringify({ questions: [withCategories] }))).toEqual([
      {
        ...validMcqItem,
        options: [
          'A bronze spear',
          'Jawbone of an ass',
          'A wooden club',
          'A sling and stone',
        ],
        answer: 1,
        categories: ['old_testament'],
      },
    ]);
  });

  test('rejects invalid MCQ shapes, option counts, types, duplicates, and answer bounds', () => {
    expect(() => parseMcqBatchResponse('{"unexpected": true}')).toThrow(
      "Expected a JSON array or an object with a 'questions' array",
    );
    expect(() => validateMcqQuestion(null, 0)).toThrow('must be an object');
    expect(() => validateMcqQuestion({ ...validMcqItem, source: ' ' }, 0)).toThrow(
      "missing a non-empty 'source' string",
    );
    expect(() =>
      validateMcqQuestion({ ...validMcqItem, options: ['A', 'B', 'C'] }, 0),
    ).toThrow("exactly 4 'options'");
    expect(() =>
      validateMcqQuestion({ ...validMcqItem, options: [1, 2, 3, 4] }, 0),
    ).toThrow("4 non-empty string 'options'");
    expect(() =>
      validateMcqQuestion({ ...validMcqItem, options: ['Saul', 'saul ', 'Paul', 'Peter'] }, 0),
    ).toThrow("duplicate 'options'");
    expect(() => validateMcqQuestion({ ...validMcqItem, answer: 4 }, 0)).toThrow(
      "integer 'answer' in [0, 3]",
    );
    expect(() => validateMcqQuestion({ ...validMcqItem, answer: 1.5 }, 0)).toThrow(
      "integer 'answer' in [0, 3]",
    );
    expect(() => validateMcqQuestion({ ...validMcqItem, answer: -1 }, 0)).toThrow(
      "integer 'answer' in [0, 3]",
    );
  });
});

describe('chunkBatches & buildPrompt', () => {
  test('splits items into fixed-size batches and rejects invalid batchSize', () => {
    expect(chunkBatches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunkBatches([], 20)).toEqual([]);
    expect(() => chunkBatches([1], 0)).toThrow(RangeError);
    expect(() => chunkBatches([1], 1.5)).toThrow(RangeError);
  });

  test('embeds formatted batch JSON and conversion instructions', () => {
    const prompt = buildPrompt(sampleRaw);
    expect(prompt).toContain("Map the 'reference' field from the input to a 'source' field");
    expect(prompt).toContain('"Judges 15:15"');
    expect(prompt).toContain('"answer": 30');
  });
});

describe('convertQuestions (mocked Gemini client)', () => {
  test('batches calls, applies JSON schema, sleeps between batches only, and writes output', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'bible-quiz-mcq-'));
    try {
      const inputFile = path.join(dir, 'raw.json');
      const outputFile = path.join(dir, 'out.json');
      const rawItems: RawQuestion[] = Array.from({ length: 5 }, (_, i) => ({
        question: `Question ${i + 1}?`,
        answer: `Answer ${i + 1}`,
        reference: `Genesis 1:${i + 1}`,
      }));
      await Bun.write(inputFile, JSON.stringify(rawItems, null, 2));

      const calls: Parameters<GeminiClient['interactions']['create']>[0][] = [];
      const sleeps: number[] = [];

      const client: GeminiClient = {
        interactions: {
          async create(params) {
            calls.push(params);
            const batchIndex = calls.length - 1;
            const start = batchIndex * 2;
            const slice = rawItems.slice(start, start + 2);
            const payload = slice.map((item) => ({
              question: item.question,
              source: item.reference,
              options: [String(item.answer), 'Wrong A', 'Wrong B', 'Wrong C'],
              answer: 0,
            }));
            return { output_text: JSON.stringify(payload) };
          },
        },
      };

      const result = await convertQuestions({
        inputFile,
        outputFile,
        batchSize: 2,
        delayMs: 250,
        client,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
        log: () => {},
        warn: () => {},
        error: () => {},
      });

      expect(calls).toHaveLength(3);
      expect(sleeps).toEqual([250, 250]);
      for (const call of calls) {
        expect(call.model).toBe(DEFAULT_MODEL);
        expect(call.store).toBe(false);
        expect(call.response_format).toEqual({
          type: 'text',
          mime_type: 'application/json',
          schema: MCQ_BATCH_JSON_SCHEMA,
        });
      }
      expect(result.totalInput).toBe(5);
      expect(result.totalConverted).toBe(5);
      expect(result.failedBatches).toBe(0);

      const saved = await Bun.file(outputFile).json();
      expect(saved).toHaveLength(5);
      expect(saved[0]).toEqual({
        question: 'Question 1?',
        source: 'Genesis 1:1',
        options: ['Answer 1', 'Wrong A', 'Wrong B', 'Wrong C'],
        answer: 0,
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('continues after a failing or malformed batch and records failedBatches', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'bible-quiz-mcq-err-'));
    try {
      const inputFile = path.join(dir, 'raw.json');
      const outputFile = path.join(dir, 'out.json');
      await Bun.write(inputFile, JSON.stringify(sampleRaw));

      let attempt = 0;
      const warnings: string[] = [];
      const errors: string[] = [];
      const client: GeminiClient = {
        interactions: {
          async create() {
            attempt += 1;
            if (attempt === 1) {
              return { output_text: 'not valid json' };
            }
            return {
              output_text: JSON.stringify([
                {
                  question: sampleRaw[1]?.question,
                  source: sampleRaw[1]?.reference,
                  options: ['20', '25', '30', '40'],
                  answer: 2,
                },
              ]),
            };
          },
        },
      };

      const result = await convertQuestions({
        inputFile,
        outputFile,
        batchSize: 1,
        delayMs: 0,
        client,
        log: () => {},
        warn: (msg) => warnings.push(msg),
        error: (msg) => errors.push(msg),
      });

      expect(result.failedBatches).toBe(1);
      expect(result.totalConverted).toBe(1);
      expect(warnings).toHaveLength(0);
      expect(errors.some((line) => line.includes('Raw response text: not valid json'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('resolves default input and output paths relative to script directory', () => {
    expect(DEFAULT_INPUT_FILE).toBe(path.join(import.meta.dir, 'raw_questions.json'));
    expect(DEFAULT_OUTPUT_FILE).toBe(path.join(import.meta.dir, 'questions.json'));
    expect(existsSync(DEFAULT_INPUT_FILE)).toBe(true);
    expect(existsSync(DEFAULT_OUTPUT_FILE)).toBe(true);
  });

  test('flags batch on length mismatch and preserves existing output when all batches fail', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'bible-quiz-mcq-preserve-'));
    try {
      const inputFile = path.join(dir, 'raw.json');
      const outputFile = path.join(dir, 'out.json');
      const sentinel = [{ question: 'Keep me?', source: 'Gen 1:1', options: ['A', 'B', 'C', 'D'], answer: 0 }];
      await Bun.write(inputFile, JSON.stringify(sampleRaw));
      await Bun.write(outputFile, JSON.stringify(sentinel));

      const errors: string[] = [];
      const client: GeminiClient = {
        interactions: {
          async create() {
            // Return only 1 MCQ for a 2-item batch
            return { output_text: JSON.stringify([validMcqItem]) };
          },
        },
      };

      const result = await convertQuestions({
        inputFile,
        outputFile,
        batchSize: 2,
        delayMs: 0,
        client,
        log: () => {},
        warn: () => {},
        error: (msg) => errors.push(msg),
      });

      expect(result.failedBatches).toBe(1);
      expect(result.totalConverted).toBe(0);
      expect(errors.some((msg) => msg.includes('expected 2 questions, received 1'))).toBe(true);
      expect(await Bun.file(outputFile).json()).toEqual(sentinel);
      expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('throws clearly when input file does not exist', async () => {
    const client: GeminiClient = {
      interactions: {
        async create() {
          throw new Error('should not be called');
        },
      },
    };
    await expect(
      convertQuestions({
        inputFile: '/tmp/does-not-exist-bible-quiz-raw.json',
        client,
      }),
    ).rejects.toThrow('Could not find /tmp/does-not-exist-bible-quiz-raw.json');
  });
});

describe('main', () => {
  test('returns exit code 1 when GEMINI_API_KEY is unset', async () => {
    const originalError = console.error;
    const messages: string[] = [];
    console.error = (...args: unknown[]) => {
      messages.push(args.map(String).join(' '));
    };
    try {
      const code = await main({}, () => {
        throw new Error('clientFactory should not be invoked');
      });
      expect(code).toBe(1);
      expect(messages.some((m) => m.includes('GEMINI_API_KEY environment variable not set'))).toBe(
        true,
      );
    } finally {
      console.error = originalError;
    }
  });
});
