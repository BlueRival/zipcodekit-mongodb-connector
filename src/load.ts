// One load. Records go into collections of their own first, with all their indexes. The commit
// puts each of them in the place of the live one, which MongoDB does in one step: a reader
// sees the old collection or the new one, never a mix.

import { type Dataset, type Load, type Part, PARTS } from 'zipcodekit';
import { step, type Store } from './database.ts';
import { documentsOf, LEDGER, loading } from './layout.ts';
import type { Lock } from './lock.ts';
import { type Entry, makeIndexes, type Place } from './structure.ts';

/** Removes what a load has left. */
export async function clear(db: Store): Promise<void> {
  for (const part of PARTS) {
    await step(db.collection(loading(part)).drop());
  }
}

async function publish(
  { db, names }: Place,
  part: Part,
  year: number,
): Promise<void> {
  await step(
    db
      .collection(loading(part))
      .rename(names.tables[part], { dropTarget: true }),
  );
  await step(
    db
      .collection<Entry>(LEDGER)
      .updateOne({ _id: names.key(part) }, { $set: { year } }),
  );
}

/** Starts a load. The lock is released when it has ended either way. */
export async function startLoad(
  place: Place,
  { year, parts }: Dataset,
  lock: Lock,
): Promise<Load> {
  const { db } = place;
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
      for (const part of parts) {
        await publish(place, part, year);
      }
      await lock.release();
    },
    async rollback() {
      await clear(db);
      await lock.release();
    },
  };
}
