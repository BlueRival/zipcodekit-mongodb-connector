// The connector against a real MongoDB: the test kit of the core, then what is particular to
// MongoDB.

import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { Collection, MongoClient } from 'mongodb';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import type { Batch, Connector } from 'zipcodekit';
import { z } from 'zod';
import { connectorTests } from 'zipcodekit/test-kit';
import { connect } from '../../src/connector.ts';
import { inDatabase, target, url } from './target.ts';

describe('the test kit', () => {
  for (const { name, run } of connectorTests(target)) {
    it(name, run);
  }
});

const points = (...zips: readonly string[]): Batch => ({
  part: 'points',
  records: zips.map(zip => ({ zip, lon: 0, lat: 0, landM2: 1, waterM2: 0 })),
});

async function using(
  work: (connector: Connector) => Promise<void>,
): Promise<void> {
  const connector = await target.connect();
  try {
    await work(connector);
  } finally {
    await connector.close();
  }
}

const YEAR = 2030;

async function load(...zips: readonly string[]): Promise<void> {
  await using(async connector => {
    await connector.prepare(['points']);
    const started = await connector.begin({ year: YEAR, parts: ['points'] });
    await started.write(points(...zips));
    await started.commit();
  });
}

const zips = async (name = 'zipcodekit_points'): Promise<readonly string[]> =>
  await inDatabase(async db =>
    z.array(z.string()).parse(await db.collection(name).distinct('zip')),
  );

const hasCode =
  (code: string) =>
  (error: Readonly<Error>): boolean =>
    'code' in error && error.code === code;

beforeEach(async () => {
  await target.reset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the collections of the person', () => {
  it('keep their views through a load', async () => {
    await load('00001');
    await inDatabase(
      async db =>
        await db.createCollection('mine', {
          viewOn: 'zipcodekit_points',
          pipeline: [],
        }),
    );
    await load('00002');
    assert.deepEqual(await zips('mine'), ['00002']);
  });

  it('are not touched when one has the name of a collection of the connector', async () => {
    await inDatabase(
      async db =>
        await db.collection('zipcodekit_points').insertOne({ zip: 'mine' }),
    );
    await using(async connector => {
      await assert.rejects(
        connector.prepare(['points']),
        hasCode('name_taken'),
      );
    });
    assert.deepEqual(await zips(), ['mine']);
  });
});

describe('the destination', () => {
  it('is another database, and names that need quotes in the shell', async () => {
    const connector = await target.connect({
      database: 'other-zips',
      tables: { points: 'my-zips' },
    });
    const client = new MongoClient(url());
    try {
      await connector.prepare(['points']);
      const started = await connector.begin({ year: YEAR, parts: ['points'] });
      await started.write(points('00001'));
      await started.commit();
      assert.deepEqual(await connector.live(), { points: YEAR });
      const db = client.db('other-zips');
      assert.equal(await db.collection('my-zips').countDocuments(), 1);
      await db.dropDatabase();
    } finally {
      await connector.close();
      await client.close();
    }
    assert.deepEqual(await zips('my-zips'), []);
  });

  it('is refused when it has a schema', async () => {
    await assert.rejects(
      target.connect({ schema: 'geo' }),
      hasCode('not_supported'),
    );
  });
});

describe('the plan', () => {
  it('does what prepare does, when a person runs it', async () => {
    await using(async connector => {
      const plan = await connector.plan(['points', 'states']);
      await inDatabase(async db => {
        // As mongosh has it.
        const shell = {
          getCollection: (name: string) => db.collection(name),
        };
        for (const step of plan) {
          await runInNewContext(step, { db: shell });
        }
      });
      assert.deepEqual(await connector.plan(['points', 'states']), []);
      assert.deepEqual(await connector.live(), {});
      const started = await connector.begin({ year: YEAR, parts: ['points'] });
      await started.rollback();
    });
  });
});

// Makes the time of the lock run out.
const expire = async (): Promise<void> => {
  await inDatabase(
    async db =>
      await db
        .collection<{ _id: string }>('zipcodekit_parts')
        .updateOne({ _id: 'lock' }, { $set: { until: new Date(0) } }),
  );
};

describe('the lock', () => {
  it('of a load that was killed runs out', async () => {
    await load('00001');
    const killed = await target.connect();
    await killed.begin({ year: YEAR, parts: ['points'] });
    await using(async connector => {
      const again = connector.begin({ year: YEAR, parts: ['points'] });
      await assert.rejects(again, hasCode('busy'));
    });
    await expire();
    await load('00002');
    assert.deepEqual(await zips(), ['00002']);
    await killed.close();
  });

  it('stops a load that lost it before its data goes live', async () => {
    await load('00001');
    const slow = await target.connect();
    const started = await slow.begin({ year: YEAR, parts: ['points'] });
    await expire();
    await load('00002');
    await assert.rejects(started.commit(), hasCode('busy'));
    await slow.close();
    assert.deepEqual(await zips(), ['00002']);
  });

  it('is renewed while a load runs', async () => {
    await load('00001');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const connector = await target.connect();
    const started = await connector.begin({ year: YEAR, parts: ['points'] });
    await expire();
    vi.advanceTimersByTime(30_000);
    await started.write(points('00002'));
    vi.useRealTimers();
    await using(async other => {
      await assert.rejects(
        other.begin({ year: YEAR, parts: ['points'] }),
        hasCode('busy'),
      );
    });
    await started.rollback();
    await connector.close();
  });
});

describe('a load', () => {
  it('fails on a boundary that MongoDB refuses, and leaves the live data alone', async () => {
    await using(async connector => {
      await connector.prepare(['boundaries']);
      const started = await connector.begin({
        year: YEAR,
        parts: ['boundaries'],
      });
      const line = [
        [0, 0],
        [1, 1],
        [0, 0],
      ] as const;
      const record = {
        zip: '00001',
        geometry: { type: 'MultiPolygon', coordinates: [[line]] },
      } as const;
      await assert.rejects(
        started.write({ part: 'boundaries', records: [record] }),
        /geo keys/u,
      );
      await started.rollback();
    });
    assert.deepEqual(await zips('zipcodekit_boundaries'), []);
  });

  it('goes on when one renewal of its lock fails', async () => {
    await load('00001');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const connector = await target.connect();
    const started = await connector.begin({ year: YEAR, parts: ['points'] });
    const update = vi
      .spyOn(Collection.prototype, 'updateOne')
      .mockRejectedValueOnce(new Error('The connection broke.'));
    vi.advanceTimersByTime(30_000);
    assert.equal(update.mock.calls.length, 1);
    vi.useRealTimers();
    await started.write(points('00002'));
    await started.commit();
    await connector.close();
    assert.deepEqual(await zips(), ['00002']);
  });
});

describe('the same counties twice', () => {
  it('are there once', async () => {
    await target.reset();
    const areas = { landM2: 1, waterM2: 0 };
    const records = ['08001', '08059'].map(county => ({
      zip: '00001',
      county,
      name: 'A',
      state: 'CO',
      ...areas,
    }));
    for (const year of [2030, 2031]) {
      await using(async connector => {
        await connector.prepare(['counties']);
        const started = await connector.begin({ year, parts: ['counties'] });
        await started.write({ part: 'counties', records });
        await started.commit();
      });
    }
    const count = await inDatabase(
      async db => await db.collection('zipcodekit_counties').countDocuments(),
    );
    assert.equal(count, 2);
  });
});

describe('connect', () => {
  it('uses the database that the address names', async () => {
    const other = new URL(url());
    other.pathname = '/other';
    const connector = await connect(other.href);
    await connector.prepare(['points']);
    await connector.close();
    await using(async inDefault => {
      assert.notDeepEqual(await inDefault.plan(['points']), []);
    });
  });

  it('says that no server answers, and never prints the address', async () => {
    await assert.rejects(
      connect('mongodb://user:secret@127.0.0.1:1/?serverSelectionTimeoutMS=50'),
      (error: Readonly<Error>) =>
        hasCode('unreachable')(error) && !error.message.includes('secret'),
    );
  });

  it('says that the server refuses the user', async () => {
    const wrong = new URL(url());
    wrong.username = 'nobody';
    wrong.password = 'wrong';
    await assert.rejects(connect(wrong.href), hasCode('denied'));
  });
});
