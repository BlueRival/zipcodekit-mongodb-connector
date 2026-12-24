// One load at a time in a database. MongoDB has no lock that ends with a connection, so this
// one runs out: the load that holds it renews it while it runs, and a load that was killed
// stops blocking others after two minutes. The clock is that of the server.

import { randomUUID } from 'node:crypto';
import type { Collection } from 'mongodb';
import { ConnectorError } from 'zipcodekit';
import { step, type Store } from './database.ts';
import { LEDGER } from './layout.ts';

const SECONDS = 120;
const RENEW_MS = 30_000;
const DUPLICATE_KEY = 11_000;

export interface Lock {
  /** Fails when another load has the lock by now. */
  check(): Promise<void>;
  release(): Promise<void>;
}

interface LockEntry {
  readonly _id: string;
  readonly owner: string;
  readonly until: Date;
}

const later = {
  $dateAdd: { startDate: '$$NOW', unit: 'second', amount: SECONDS },
};

const BUSY = [
  'busy',
  'Another load into this database is running, or was killed less than two minutes ago. Try again when it has ended.',
] as const;

type Entries = Pick<Collection<LockEntry>, 'updateOne' | 'deleteOne'>;

// Takes away a lock that ran out, and puts in its own. When another load has the lock, its
// _id stops the insert.
async function take(entries: Entries, owner: string): Promise<void> {
  await step(
    entries.deleteOne({ _id: 'lock', $expr: { $lt: ['$until', '$$NOW'] } }),
  );
  await step(
    entries.updateOne({ _id: 'lock', owner }, [{ $set: { until: later } }], {
      upsert: true,
    }),
    { [DUPLICATE_KEY]: BUSY },
  );
}

export async function takeLock(db: Store): Promise<Lock> {
  const entries = db.collection<LockEntry>(LEDGER);
  const owner = randomUUID();
  await take(entries, owner);
  const renew = async (): Promise<boolean> => {
    const { matchedCount } = await step(
      entries.updateOne({ _id: 'lock', owner }, [{ $set: { until: later } }]),
    );
    return matchedCount === 1;
  };
  // A renewal that fails is not an error yet: check() decides before the data goes live.
  const timer = setInterval(() => {
    renew().catch(() => {});
  }, RENEW_MS);
  return {
    async check() {
      if (!(await renew())) {
        throw new ConnectorError(...BUSY);
      }
    },
    async release() {
      clearInterval(timer);
      await step(entries.deleteOne({ _id: 'lock', owner }));
    },
  };
}
