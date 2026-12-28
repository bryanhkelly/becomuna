/**
 * Preloaded into the API integration run (NODE_OPTIONS=--import). Notes each
 * canonical operation the running API answered and with which status, from the
 * responses themselves, so a file that only mentions an operation counts for
 * nothing. It changes no product code and records no request or response data.
 */
import { appendFileSync, mkdirSync } from 'node:fs';
import { subscribe } from 'node:diagnostics_channel';
import { join } from 'node:path';
import process from 'node:process';

const directory = process.env.BECOMUNA_OPERATION_EVIDENCE;

if (directory) {
  const seen = new Set();
  subscribe('fastify.initialization', ({ fastify }) => {
    fastify.addHook('onResponse', (request, reply, done) => {
      const operation = request.routeOptions?.schema?.operationId;
      const line = `${operation} ${reply.statusCode}`;
      if (operation && !seen.has(line)) {
        if (seen.size === 0) mkdirSync(directory, { recursive: true });
        seen.add(line);
        // Synchronous: the test runner may end the process at any time.
        appendFileSync(join(directory, `${process.pid}.txt`), line + '\n');
      }
      done();
    });
  });
}
