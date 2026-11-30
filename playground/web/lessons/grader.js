// Use the same test runner as `sprout test`. Each named check needs an interpreter
// verdict. Exiting the student's program early must not count as a pass.
export async function gradeLesson(createEngine, { answer, checks, explain }, onStart = () => {}) {
  const marker = 'lesson-' + crypto.randomUUID() + '-';
  const verdict = new RegExp('^  (ok|x)  ' + marker + '(\\d+)(?: \\(stopped by an error\\))?$');
  const results = checks.map(() => null);
  const outputLimit = 24000;
  let output = '';
  let truncated = false;

  function record(line) {
    const text = String(line).replace(/\x1b\[[\d;]*m/g, '');
    const match = verdict.exec(text);
    if (match) {
      const index = Number(match[2]) - 1;
      if (index >= 0 && index < results.length) results[index] = match[1] === 'ok';
    }
    if (output.length < outputLimit) {
      const readable = text.replaceAll(marker, 'Check ') + '\n';
      const room = outputLimit - output.length;
      output += readable.slice(0, room);
      if (readable.length > room) truncated = true;
    } else {
      truncated = true;
    }
  }

  const engine = await createEngine({ noInitialRun: true, print: record, printErr: record });
  const tests = checks.map((expression, index) =>
    'test "' + marker + (index + 1) + '":\n    expect ' + expression);
  const source = [answer, explain ? 'learn on' : '', ...tests].join('\n\n') + '\n';
  engine.FS.writeFile('/lesson.sprout', source);
  onStart();
  let exitCode;
  try {
    exitCode = engine.callMain(['test', '/lesson.sprout', '--sandbox']);
  } catch (error) {
    if (typeof error?.status !== 'number') throw error;
    exitCode = error.status;
  }
  if (truncated) output += '\nFurther output was omitted.';
  return { exitCode, results, output: output.trim() };
}
