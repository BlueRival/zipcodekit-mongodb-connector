// What the connector remembers in the database: the layout of each collection, and the year of its
// data. The loader and the client both read it.

import type { Db } from 'mongodb';
import { z } from 'zod';
import { LEDGER } from './layout.ts';
import type { Names } from './names.ts';
import { type Part, PARTS } from './shared/index.ts';

const entrySchema = z.object({
  _id: z.string(),
  layout: z.int().min(0),
  year: z.int().optional(),
});

/** What the connector remembers of a part. */
export interface Entry {
  readonly _id: string;
  readonly layout: number;
  readonly year?: number;
}

export interface Known extends Omit<z.output<typeof entrySchema>, '_id'> {
  readonly part: Part;
}

/** The parts for these names. The ledger also has the collections of other names. */
export async function readLedger(
  db: Readonly<Pick<Db, 'collection'>>,
  names: Names,
): Promise<readonly Known[]> {
  const found = db
    .collection<Entry>(LEDGER)
    .find({ _id: { $in: PARTS.map(part => names.key(part)) } });
  const entries = z.array(entrySchema).parse(await found.toArray());
  return PARTS.flatMap(part => {
    const entry = entries.find(({ _id }) => _id === names.key(part));
    return entry === undefined ? [] : [{ ...entry, part }];
  });
}
