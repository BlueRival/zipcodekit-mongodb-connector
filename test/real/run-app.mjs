// A real run of the installed package in an app that has no zipcodekit. Any difference ends the
// run with an error.
//
//   node .real/run-app.mjs   (test/real/install-package.sh puts it there)

import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ClientError, openClient } from '@zipcodekit/mongodb';

const installed = join(import.meta.dirname, 'node_modules', '@zipcodekit');
assert.ok(existsSync(join(installed, 'mongodb', 'node_modules')));
assert.ok(
  !existsSync(join(installed, 'mongodb', 'node_modules', 'zipcodekit')),
);

await assert.rejects(
  openClient({
    url: 'mongodb://user:secret@127.0.0.1:1/?serverSelectionTimeoutMS=50',
  }),
  error => error instanceof ClientError && error.code === 'unreachable',
);
console.log('an app needs no zipcodekit for the client');
