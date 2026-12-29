// One load. Records go into collections of their own first, with all their indexes. The commit
// puts each of them in the place of the live one, which MongoDB does in one step: a reader
// sees the old collection or the new one, never a mix.

import { type Dataset, type Load, PARTS } from 'zipcodekit';
import { step, type Store } from './database.ts';
import { documentsOf, LAYOUT, LEDGER, loading } from './layout.ts';
import type { Entry } from './ledger.ts';
import type { Lock } from './lock.ts';
import { makeIndexes, type Place } from './structure.ts';

/** Removes what a load has left. */
export async function clear(db: Store): Promise<void> {
  for (const part of PARTS) {
    await step(db.collection(loading(part)).drop());
  }
}

// MongoDB switches one collection at a time. The switches go out together, before anything
// else, so the moment between the first and the last is as short as it can be.
async function publish(
  { db, names }: Place,
  { parts, year }: Dataset,
): Promise<void> {
  await Promise.all(
    parts.map(
      async part =>
        await step(
          db
            .collection(loading(part))
            .rename(names.tables[part], { dropTarget: true }),
        ),
    ),
  );
  for (const part of parts) {
    await step(
      db
        .collection<Entry>(LEDGER)
        .updateOne(
          { _id: names.key(part) },
          { $set: { layout: LAYOUT, year } },
        ),
    );
  }
}

/** Starts a load. The lock is released when it has ended either way. */
export async function startLoad(
  place: Place,
  dataset: Dataset,
  lock: Lock,
): Promise<Load> {
  const { db } = place;
  const { parts } = dataset;
  await clear(db);
  for (const part of parts) {
    await makeIndexes(db, part, loading(part));
  }
  return {
    async write(batch) {
      await step(
        db.collection(loading(batch.part)).insertMany(documentsOf(batch)),
      );
    },
    async commit() {
      await lock.check();
      await publish(place, dataset);
      await lock.release();
    },
    async rollback() {
      await clear(db);
      await lock.release();
    },
  };
}
