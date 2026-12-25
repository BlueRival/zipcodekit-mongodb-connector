// The connector of zipcodekit for MongoDB.

import {
  type Connect,
  ConnectorError,
  type Dataset,
  type Part,
  PARTS,
} from 'zipcodekit';
import { openDatabase } from './database.ts';
import { startLoad } from './load.ts';
import { type Lock, takeLock } from './lock.ts';
import { namesOf } from './names.ts';
import {
  liveYears,
  make,
  missingParts,
  type Place,
  stepsInShell,
} from './structure.ts';

async function refuseUnprepared(place: Place, dataset: Dataset): Promise<void> {
  if ((await missingParts(place, dataset.parts)).length > 0) {
    throw new ConnectorError(
      'not_prepared',
      'The collections are missing or too old. Load without --data-only to make them.',
    );
  }
}

async function prepare(place: Place, parts: readonly Part[]): Promise<void> {
  for (const part of await missingParts(place, parts)) {
    await make(place, part);
  }
}

export const connect: Connect = async (url, destination = {}) => {
  const names = namesOf(destination);
  const database = await openDatabase(url, destination.database);
  const place: Place = { db: database.db, names };
  const locks: Lock[] = [];
  return {
    parts: PARTS,
    tables: names.tables,
    plan: async parts =>
      (await missingParts(place, parts)).flatMap(part =>
        stepsInShell(names, part),
      ),
    prepare: async parts => {
      await prepare(place, parts);
    },
    live: async () => await liveYears(place),
    begin: async dataset => {
      await refuseUnprepared(place, dataset);
      const lock = await takeLock(place.db);
      locks.push(lock);
      return await startLoad(place, dataset, lock);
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
