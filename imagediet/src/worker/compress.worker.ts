import { processImage } from './pipeline';
import { ProcessingError } from '../lib/errors';
import type { JobRequest, WorkerMessage } from '../lib/types';

// Typed narrowly to avoid pulling the WebWorker lib (it clashes with DOM types).
const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<JobRequest>) => void) | null;
  postMessage(message: WorkerMessage, transfer?: Transferable[]): void;
};

ctx.onmessage = async (ev: MessageEvent<JobRequest>) => {
  const req = ev.data;
  if (!req || req.type !== 'process') return;
  const { jobId } = req;
  try {
    const result = await processImage(req.file, req.name, req.settings, (stage) => {
      ctx.postMessage({ type: 'progress', jobId, stage } satisfies WorkerMessage);
    });
    ctx.postMessage({ type: 'result', jobId, result } satisfies WorkerMessage, [result.data]);
  } catch (e) {
    const err =
      e instanceof ProcessingError
        ? e
        : new ProcessingError('encode', e instanceof Error ? e.message : String(e));
    ctx.postMessage({ type: 'error', jobId, code: err.code, message: err.message } satisfies WorkerMessage);
  }
};
