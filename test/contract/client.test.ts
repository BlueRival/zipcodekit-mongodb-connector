// The client against a real MongoDB: the tests that the client of every database passes, then what no
// other database has.

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { connect } from '../../src/index.ts';
import { ask } from '../../src/source.ts';
import { clientTests } from '../shared/client-tests.ts';
import { POINTS } from '../shared/data.ts';
import { clientTarget } from './client-target.ts';
import { target, url } from './target.ts';

describe('the shared client tests', () => {
  for (const { name, run } of clientTests(clientTarget)) {
    it(name, run);
  }
});

describe('the client of MongoDB', () => {
  it('looks in the database that the address names', async () => {
    await target.reset();
    const connector = await clientTarget.loader();
    await connector.prepare(['points']);
    const filling = await connector.begin({ year: 2030, parts: ['points'] });
    await filling.write(POINTS);
    await filling.commit();
    await connector.close();
    const named = new URL(url());
    named.pathname = '/zipcodekit';
    const client = await connect({ url: named.href });
    assert.equal((await client.find('80001'))?.zip, '80001');
    await client.close();
  });
});

const switched = (): Error => Object.assign(new Error('killed'), { code: 175 });

describe('a question that a switch of the collection ends', () => {
  it('is asked again', async () => {
    const failures = [switched(), switched()];
    const answer = await ask(async () => {
      const failure = failures.pop();
      return await (failure === undefined
        ? Promise.resolve('found')
        : Promise.reject(failure));
    });
    assert.equal(answer, 'found');
  });

  it('is not asked forever', async () => {
    const asked: number[] = [];
    await assert.rejects(
      ask(async () => {
        asked.push(asked.length);
        return await Promise.reject(switched());
      }),
      /killed/u,
    );
    assert.equal(asked.length, 5);
  });
});
