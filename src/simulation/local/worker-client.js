export function computeInWorker(request, done) {
  const worker = new Worker(new URL('./ai-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = event => {
    worker.terminate();
    done(event.data.error ?? null, event.data.action);
  };
  worker.onerror = event => {
    worker.terminate();
    done(event.message || 'AI worker error');
  };
  worker.postMessage(request);
  return () => worker.terminate();
}
