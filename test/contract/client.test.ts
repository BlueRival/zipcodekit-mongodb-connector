// The client against a real MongoDB: the tests that the client of every database passes, then what
// is particular to MongoDB.

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'vitest';
import { connect } from '../../src/connector.ts';
import { openClient } from '../../src/index.ts';
import { ask } from '../../src/source.ts';
import {
  type ClientTarget,
  clientTests,
  loadWith,
} from '../shared/client-tests.ts';
import { EVERYTHING } from '../shared/data.ts';
import { inDatabase, target, url } from './target.ts';

const clientTarget: ClientTarget = {
  open: async location => await openClient({ url: url(), ...location }),
  openNowhere: async () =>
    await openClient({
      url: 'mongodb://user:secret@127.0.0.1:1/?serverSelectionTimeoutMS=50',
    }),
  async load(data, location) {
    await loadWith(await connect(url(), location), data);
  },
  reset: async () => {
    await target.reset();
  },
};

describe('the shared client tests', () => {
  for (const { name, run } of clientTests(clientTarget)) {
    it(name, run);
  }
});

describe('the client of MongoDB', () => {
  beforeEach(async () => {
    await target.reset();
    await clientTarget.load({ year: 2030, batches: EVERYTHING });
  });

  it('says that the server refuses the user', async () => {
    const wrong = new URL(url());
    wrong.username = 'nobody';
    wrong.password = 'wrong';
    await assert.rejects(openClient({ url: wrong.href }), { code: 'denied' });
  });

  it('looks in the database that is named, or else in the address', async () => {
    const elsewhere = await openClient({ url: url(), database: 'other' });
    assert.deepEqual(await elsewhere.loaded(), {});
    await elsewhere.close();
    const named = new URL(url());
    named.pathname = '/zipcodekit';
    const client = await openClient({ url: named.href });
    assert.equal((await client.find('80001'))?.zip, '80001');
    await client.close();
    await assert.rejects(openClient({ url: url(), schema: 'mine' }), {
      code: 'not_supported',
    });
  });

  it('says that the server could not answer', async () => {
    const client = await openClient({ url: url() });
    await inDatabase(async db => {
      await db.collection('zipcodekit_points').drop();
      await db.createCollection('zipcodekit_points', {
        viewOn: 'zipcodekit_states',
        pipeline: [{ $match: { $expr: { $divide: [1, 0] } } }],
      });
    });
    await assert.rejects(client.find('80001'), { code: 'failed' });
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
