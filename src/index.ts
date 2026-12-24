// The connector of zipcodekit for MongoDB.

import { type Connect, ConnectorError, type Dataset, PARTS } from 'zipcodekit';
import { openDatabase, type Store } from './database.ts';
import { startLoad } from './load.ts';
import { type Lock, takeLock } from './lock.ts';
import { liveYears, make, missingParts, stepsInShell } from './structure.ts';

async function refuseUnprepared(db: Store, dataset: Dataset): Promise<void> {
  if ((await missingParts(db, dataset.parts)).length > 0) {
    throw new ConnectorError(
      'not_prepared',
      'The collections are missing or too old. Load without --data-only to make them.',
    );
  }
}

export const connect: Connect = async url => {
  const database = await openDatabase(url);
  const { db } = database;
  const locks: Lock[] = [];
  return {
    parts: PARTS,
    plan: async parts =>
      (await missingParts(db, parts)).flatMap(part => stepsInShell(part)),
    prepare: async parts => {
      for (const part of await missingParts(db, parts)) {
        await make(db, part);
      }
    },
    live: async () => await liveYears(db),
    begin: async dataset => {
      await refuseUnprepared(db, dataset);
      const lock = await takeLock(db);
      locks.push(lock);
      return await startLoad(db, dataset, lock);
    },
    close: async () => {
      // A load that was not ended does not block the next one.
      for (const lock of locks) {
        await lock.release();
      }
      await database.close();
    },
  };
};
