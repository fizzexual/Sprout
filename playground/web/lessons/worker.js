// A fresh worker gives each attempt its own interpreter and virtual filesystem.
self.onmessage = async ({ data }) => {
  try {
    importScripts('../sprout.js');
    const { gradeLesson } = await import('./grader.js');
    const playground = new URL('../', self.location.href);
    const createEngine = options => createSprout({
      ...options,
      locateFile: filename => new URL(filename, playground).href,
    });
    const result = await gradeLesson(createEngine, data, () => self.postMessage({ type: 'started' }));
    self.postMessage({ type: 'result', result });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message || String(error) });
  }
};
