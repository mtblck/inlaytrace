/**
 * A batch's worker thread: one image at a time, so memory holds one image's
 * pixels per worker. Each message is a file to trace (job.mjs `runTask`);
 * the answer is its record for the summary and the report.
 */
import { parentPort } from 'node:worker_threads'
import { runTask } from './job.mjs'

parentPort.on('message', async (task) => parentPort.postMessage(await runTask(task)))
