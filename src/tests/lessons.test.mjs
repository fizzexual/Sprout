// Run against the same generated sprout.js and sprout.wasm that Pages serves.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { examples, encodeLesson, readLesson } from '../../playground/web/lessons/lesson.js';
import { gradeLesson } from '../../playground/web/lessons/grader.js';

const require = createRequire(import.meta.url);
const createEngine = require(resolve(process.argv[2] ?? 'site', 'sprout.js'));
const twice = examples.get('double');
const custom = { ...twice, title: 'Урок 🌱', prompt: 'Use < and >.\nThen check your answer.' };
assert.deepEqual(readLesson(encodeLesson(custom)), custom);
assert.deepEqual(readLesson(''), twice);
assert.throws(() => readLesson('#lesson=v2.hello'));
assert.throws(() => readLesson('#lesson=v1.broken!'));
assert.throws(() => encodeLesson({ ...twice, checks: [] }));
assert.throws(() => encodeLesson({ ...twice, checks: ['yes\nno'] }));
assert.throws(() => encodeLesson({ ...twice, starter: '界'.repeat(4000) }));

async function grade(answer, lesson = twice, explain = false) {
  const previousExitCode = process.exitCode;
  try {
    return await gradeLesson(createEngine, { answer, checks: lesson.checks, explain });
  } finally {
    // Sprout's exit code belongs to the attempted answer, not this Node process.
    process.exitCode = previousExitCode;
  }
}

const answers = {
  double: 'task twice(n):\n    give n * 2',
  greeting: 'task greet(name):\n    give "Hello, " + name + "!"',
  sum: 'task add_up(numbers):\n    make total = 0\n    for each n in numbers:\n        set total += n\n    give total',
};
for (const [id, lesson] of examples) {
  const correct = await grade(answers[id], lesson);
  assert.equal(correct.exitCode, 0);
  assert.deepEqual(correct.results, lesson.checks.map(() => true));
  const starter = await grade(lesson.starter, lesson);
  assert.equal(starter.exitCode, 1);
  assert.ok(starter.results.includes(false));
  assert.ok(starter.results.every(result => result !== null));
}

const partial = await grade(twice.starter);
assert.deepEqual(partial.results, [false, true, false]);
const early = await grade('exit(0)');
assert.deepEqual(early.results, [null, null, null]);
const invalid = await grade('task twice(:');
assert.notEqual(invalid.exitCode, 0);
assert.deepEqual(invalid.results, [null, null, null]);
const narrated = await grade(answers.double, twice, true);
assert.deepEqual(narrated.results, [true, true, true]);
assert.ok(narrated.output.includes('twice') && !narrated.output.includes('lesson-'));
console.log('Lesson links and grading passed against the Pages WebAssembly build.');
