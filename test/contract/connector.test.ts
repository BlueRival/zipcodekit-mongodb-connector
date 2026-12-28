// The connector against a real MongoDB: the tests that every database passes.

import { describe, it } from 'vitest';
import { databaseTests } from 'zipcodekit/test-kit';
import { target } from './target.ts';

describe('the tests of every database', () => {
  for (const { name, run } of databaseTests(target)) {
    it(name, run);
  }
});
