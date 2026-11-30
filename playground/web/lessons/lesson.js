export const examples = new Map([
  ['double', {
    title: 'Double a number',
    prompt: 'Write a task named twice that returns its input multiplied by two. Make it work for positive numbers, zero, and negative numbers.',
    starter: 'task twice(n):\n    give n\n',
    checks: ['twice(4) == 8', 'twice(0) == 0', 'twice(-3) == -6'],
  }],
  ['greeting', {
    title: 'Greet a friend',
    prompt: 'Write a task named greet that welcomes someone by name. For Ada, it should return the text "Hello, Ada!".',
    starter: 'task greet(name):\n    give name\n',
    checks: ['greet("Ada") == "Hello, Ada!"', 'greet("Lin") == "Hello, Lin!"'],
  }],
  ['sum', {
    title: 'Add up a list',
    prompt: 'Walk through the list and return the sum of its numbers. An empty list should give zero.',
    starter: 'task add_up(numbers):\n    make total = 0\n    for each number in numbers:\n        set total += 0\n    give total\n',
    checks: ['add_up([2, 5, 3]) == 10', 'add_up([]) == 0', 'add_up([-4, 1]) == -3'],
  }],
]);

const maxBytes = 8192;
const prefix = '#lesson=v1.';

function field(value, label, limit, allowEmpty = false) {
  if (typeof value !== 'string' || value.includes('\0') || (!allowEmpty && !value.trim())) {
    throw new Error('Enter ' + label + '.');
  }
  if (value.length > limit) throw new Error(label + ' is too long.');
  return allowEmpty ? value : value.trim();
}

function validate(value) {
  if (!value || typeof value !== 'object') throw new Error('This link has no lesson.');
  const title = field(value.title, 'a title', 100);
  const prompt = field(value.prompt, 'instructions', 1500);
  const starter = field(value.starter, 'starter code', 4000, true);
  if (!Array.isArray(value.checks) || value.checks.length < 1 || value.checks.length > 12) {
    throw new Error('Add between 1 and 12 checks, one per line.');
  }
  const checks = value.checks.map(value => {
    const line = field(value, 'a check', 300);
    if (/[\r\n]/.test(line) || line.startsWith('~')) {
      throw new Error('Each check needs one Sprout expression on its own line.');
    }
    return line;
  });
  return { title, prompt, starter, checks };
}

export function encodeLesson(input) {
  const bytes = new TextEncoder().encode(JSON.stringify(validate(input)));
  if (bytes.length > maxBytes) throw new Error('Shorten this lesson to fit in a shareable link.');
  const base64 = btoa(String.fromCharCode(...bytes));
  return prefix + base64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function readLesson(hash) {
  const id = hash.slice(1) || 'double';
  if (examples.has(id)) return examples.get(id);
  if (!hash.startsWith(prefix)) throw new Error('This lesson link is incomplete or uses an unknown version.');
  const encoded = hash.slice(prefix.length);
  if (encoded.length > Math.ceil(maxBytes * 4 / 3) || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error('This lesson link is damaged or too long.');
  }
  let lesson;
  try {
    const binary = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    lesson = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error('This lesson link is damaged. Ask the author to copy it again.');
  }
  return validate(lesson);
}
