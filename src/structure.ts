// What is in the database, and what is missing there.

import { z } from 'zod';
import { ConnectorError, type Part, PARTS } from 'zipcodekit';
import { step, type Store } from './database.ts';
import { INDEXES, LAYOUT, LEDGER } from './layout.ts';
import type { Names } from './names.ts';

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

/** A database, and the names of our collections in it. */
export interface Place {
  readonly db: Store;
  readonly names: Names;
}

interface Known extends Omit<z.output<typeof entrySchema>, '_id'> {
  readonly part: Part;
}

// The ledger also has the collections that the person has under other names.
async function readLedger({ db, names }: Place): Promise<readonly Known[]> {
  const found = db
    .collection<Entry>(LEDGER)
    .find({ _id: { $in: PARTS.map(part => names.key(part)) } });
  const entries = z.array(entrySchema).parse(await step(found.toArray()));
  return PARTS.flatMap(part => {
    const entry = entries.find(({ _id }) => _id === names.key(part));
    return entry === undefined ? [] : [{ ...entry, part }];
  });
}

/** The parts whose collection is missing or older than this version makes it. */
export async function missingParts(
  place: Place,
  parts: readonly Part[],
): Promise<readonly Part[]> {
  const known = await readLedger(place);
  if (known.some(({ layout }) => layout > LAYOUT)) {
    throw new ConnectorError(
      'newer_layout',
      'A newer version of @zipcodekit/mongodb made these collections. Update @zipcodekit/mongodb.',
    );
  }
  return parts.filter(
    part => !known.some(one => one.part === part && one.layout === LAYOUT),
  );
}

const inShell = (name: string, call: string, args: readonly object[]): string =>
  `db.getCollection('${name}').${call}(${args.map(value => JSON.stringify(value)).join(', ')});`;

/** The same steps as `make`, as a person types them in mongosh. */
export const stepsInShell = (
  { tables, key: keyOf }: Names,
  part: Part,
): readonly string[] => [
  ...INDEXES[part].map(({ key, unique }) =>
    unique === undefined
      ? inShell(tables[part], 'createIndex', [key])
      : inShell(tables[part], 'createIndex', [key, { unique }]),
  ),
  inShell(LEDGER, 'updateOne', [
    { _id: keyOf(part) },
    { $set: { layout: LAYOUT } },
    { upsert: true },
  ]),
];

/** Makes the indexes of a part in a collection, which makes the collection too. */
export async function makeIndexes(
  db: Store,
  part: Part,
  name: string,
): Promise<void> {
  await step(
    db
      .collection(name)
      .createIndexes(
        INDEXES[part].map(({ key, ...rest }) => ({ key, ...rest })),
      ),
  );
}

async function refuseTakenName(place: Place, part: Part): Promise<void> {
  const name = place.names.tables[part];
  const [taken] = await step(
    place.db.listCollections({ name }, { nameOnly: true }).toArray(),
  );
  const known = (await readLedger(place)).find(one => one.part === part);
  if (taken !== undefined && known === undefined) {
    throw new ConnectorError(
      'name_taken',
      `The database has a collection ${name} that this tool did not make for ${part}. Rename it, or choose another name with --tables.`,
    );
  }
}

/** Makes the live collection of a part, empty when it was not there. */
export async function make(place: Place, part: Part): Promise<void> {
  const { db, names } = place;
  await refuseTakenName(place, part);
  const ledger = db.collection<Entry>(LEDGER);
  const record = async (layout: number): Promise<void> => {
    await step(
      ledger.updateOne(
        { _id: names.key(part) },
        { $set: { layout } },
        { upsert: true },
      ),
    );
  };
  // First, so that a run that is cut off here is known to be the tool's own.
  await record(0);
  await makeIndexes(db, part, names.tables[part]);
  await record(LAYOUT);
}

/** The year of the data of each part that has data. */
export async function liveYears(
  place: Place,
): Promise<Readonly<Partial<Record<Part, number>>>> {
  const known = await readLedger(place);
  return Object.fromEntries(
    known.flatMap(({ part, year }) =>
      year === undefined ? [] : [[part, year]],
    ),
  );
}
