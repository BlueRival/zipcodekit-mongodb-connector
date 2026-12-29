// The connector against a real MongoDB: the test kit of the core, then what is particular to
// MongoDB.

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { databaseTests } from 'zipcodekit/test-kit';
import { connect as connectClient } from '../../src/index.ts';
import { inDatabase, target, url } from './target.ts';

describe('the tests of every database', () => {
  for (const { name, run } of databaseTests(target)) {
    it(name, run);
  }
});

const PLACE = { zip: '00000', lon: 0, lat: 0, landM2: 1, waterM2: 0 };

describe('the collections of version 0.4', () => {
  it('keep their layout until a load has replaced them', async () => {
    await target.reset();
    await inDatabase(async db => {
      await db.collection('zipcodekit_points').insertOne({ ...PLACE });
      await db
        .collection<{ _id: string; layout: number; year: number }>(
          'zipcodekit_parts',
        )
        .insertOne({ _id: 'points', layout: 1, year: 2026 });
    });
    const connector = await target.connect();
    const client = await connectClient({ url: url() });
    try {
      await connector.prepare(['points']);
      await assert.rejects(client.find('00000'), { code: 'older_layout' });
      const load = await connector.begin({ year: 2030, parts: ['points'] });
      await load.write({
        part: 'points',
        records: [{ ...PLACE, tags: ['standard'] }],
      });
      await load.commit();
      assert.deepEqual((await client.find('00000'))?.tags, ['standard']);
    } finally {
      await client.close();
      await connector.close();
    }
  });
});
