import { examples, encodeLesson, readLesson } from './lesson.js';

const byId = id => document.getElementById(id);
const answer = byId('answer');
const picker = byId('lesson-picker');
const author = byId('author');
const resultText = byId('result');
const outputPanel = byId('output-panel');
let lesson;
let draftKey;
let worker;
let deadline;

function endRun() {
  clearTimeout(deadline);
  worker?.terminate();
  worker = null;
  byId('check').disabled = false;
  byId('explain').disabled = false;
  byId('stop').hidden = true;
}

function showChecks(results = []) {
  const rows = lesson.checks.map((expression, i) => {
    const row = document.createElement('li');
    const check = document.createElement('code');
    check.textContent = expression;
    const status = document.createElement('small');
    const passed = results[i];
    status.dataset.state = passed === true ? 'pass' : passed === false ? 'fail' : 'pending';
    status.textContent = passed === true ? 'Passed' : passed === false ? 'Failed' : 'Not run';
    row.append(check, status);
    return row;
  });
  byId('checks').replaceChildren(...rows);
}

function clearResult() {
  endRun();
  resultText.textContent = '';
  byId('output').textContent = '';
  outputPanel.hidden = true;
  outputPanel.open = false;
  showChecks();
}

function openLesson() {
  endRun();
  author.close();
  byId('loading').hidden = true;
  byId('create').disabled = false;
  byId('manual-copy').hidden = true;
  byId('copy-status').textContent = '';
  try {
    lesson = readLesson(location.hash);
  } catch (error) {
    lesson = null;
    byId('link-error').textContent = error.message;
    byId('invalid').hidden = false;
    byId('lesson').hidden = true;
    document.title = 'Lesson unavailable · Sprout';
    return;
  }
  byId('invalid').hidden = true;
  byId('lesson').hidden = false;
  document.title = lesson.title + ' · Sprout lessons';
  byId('lesson-title').textContent = lesson.title;
  byId('prompt').textContent = lesson.prompt;
  const id = location.hash.slice(1) || 'double';
  picker.replaceChildren(...Array.from(examples, ([key, item]) => new Option(item.title, key)));
  if (!examples.has(id)) picker.add(new Option(lesson.title, 'custom'));
  picker.value = examples.has(id) ? id : 'custom';
  draftKey = 'sprout:answer:' + id;
  answer.value = lesson.starter;
  try {
    answer.value = sessionStorage.getItem(draftKey) ?? lesson.starter;
  } catch { /* The lesson still works when browser storage is unavailable. */ }
  byId('explain').checked = false;
  clearResult();
}

function showResult({ results, exitCode, output }) {
  endRun();
  showChecks(results);
  const passed = results.filter(value => value === true).length;
  const complete = results.every(value => typeof value === 'boolean');
  if (!complete) {
    resultText.textContent = 'Sprout stopped before it finished the checks. See the interpreter output.';
  } else if (passed === results.length && exitCode !== 0) {
    resultText.textContent = 'The checks passed, but your program reported an error.';
  } else {
    resultText.textContent = passed + ' of ' + results.length + ' checks passed.';
  }
  byId('output').textContent = output || 'The interpreter returned no output.';
  outputPanel.hidden = false;
  outputPanel.open = !complete || exitCode !== 0 || byId('explain').checked;
}

function runChecks() {
  if (!lesson || worker) return;
  clearResult();
  const fail = message => {
    endRun();
    resultText.textContent = message;
  };
  try {
    const current = new Worker(new URL('./worker.js', import.meta.url));
    worker = current;
    byId('check').disabled = true;
    byId('explain').disabled = true;
    byId('stop').hidden = false;
    resultText.textContent = 'Loading Sprout…';
    deadline = setTimeout(() => fail('The interpreter took too long to load. Try again.'), 30000);
    current.onmessage = ({ data }) => {
      if (worker !== current) return;
      if (data.type === 'started') {
        resultText.textContent = 'Checking your answer…';
        clearTimeout(deadline);
        deadline = setTimeout(() => fail('Stopped after 5 seconds. Check your loops and try again.'), 5000);
      } else if (data.type === 'result') {
        showResult(data.result);
      } else if (data.type === 'error') {
        fail('Sprout could not finish. ' + data.message);
      }
    };
    current.onerror = () => {
      if (worker === current) fail('The interpreter could not run. Reload this page and try again.');
    };
    current.postMessage({ answer: answer.value, checks: lesson.checks, explain: byId('explain').checked });
  } catch (error) {
    fail('The interpreter could not start. ' + error.message);
  }
}

byId('check').addEventListener('click', runChecks);
byId('stop').addEventListener('click', () => {
  endRun();
  resultText.textContent = 'Check stopped.';
});
answer.addEventListener('input', () => {
  clearResult();
  try {
    sessionStorage.setItem(draftKey, answer.value);
  } catch { /* Keep editing when the browser cannot save the draft. */ }
});
answer.addEventListener('keydown', event => {
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    runChecks();
  }
});
picker.addEventListener('change', () => {
  if (examples.has(picker.value)) location.hash = picker.value;
});
byId('copy').addEventListener('click', async () => {
  const url = new URL(location.href);
  if (!url.hash) url.hash = 'double';
  try {
    await navigator.clipboard.writeText(url.href);
    byId('copy-status').textContent = 'Link copied';
  } catch {
    byId('manual-copy').hidden = false;
    const input = byId('share-url');
    input.value = url.href;
    input.focus();
    input.select();
  }
});

byId('create').addEventListener('click', () => {
  const template = lesson ?? examples.get('double');
  byId('name-input').value = template.title;
  byId('prompt-input').value = template.prompt;
  byId('starter-input').value = template.starter;
  byId('checks-input').value = template.checks.join('\n');
  byId('form-error').hidden = true;
  author.showModal();
  byId('name-input').focus();
  byId('name-input').select();
});
byId('cancel').addEventListener('click', () => author.close());
byId('author-form').addEventListener('submit', event => {
  event.preventDefault();
  const checks = byId('checks-input').value.split('\n').map(line => line.trim()).filter(Boolean);
  try {
    const hash = encodeLesson({
      title: byId('name-input').value,
      prompt: byId('prompt-input').value,
      starter: byId('starter-input').value,
      checks,
    });
    if (location.hash === hash) openLesson();
    else location.hash = hash;
    author.close();
  } catch (error) {
    byId('form-error').textContent = error.message;
    byId('form-error').hidden = false;
  }
});

window.addEventListener('hashchange', openLesson);
window.addEventListener('pagehide', endRun);
openLesson();
