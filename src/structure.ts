// What is in the database, and what is missing there.

import { z } from 'zod';
import { ConnectorError, type Part, PARTS } from 'zipcodekit';
import { step, type Store } from './database.ts';
import { INDEXES, LAYOUT, LEDGER, live } from './layout.ts';

const entrySchema = z.object({
  _id: z.enum(PARTS),
  layout: z.int().min(0),
  year: z.int().optional(),
});

/** What the connector remembers of a part. */
export interface Entry {
  readonly _id: string;
  readonly layout: number;
  readonly year?: number;
}

type Known = z.output<typeof entrySchema>;

async function readLedger(db: Store): Promise<readonly Known[]> {
  const found = db
    .collection<Entry>(LEDGER)
    .find({ _id: { $in: [...PARTS] } })
    .sort({ _id: 1 });
  return z.array(entrySchema).parse(await step(found.toArray()));
}

/** The parts whose collection is missing or older than this version makes it. */
export async function missingParts(
  db: Store,
  parts: readonly Part[],
): Promise<readonly Part[]> {
  const known = await readLedger(db);
  if (known.some(({ layout }) => layout > LAYOUT)) {
    throw new ConnectorError(
      'newer_layout',
      'A newer version of @zipcodekit/mongodb made these collections. Update @zipcodekit/mongodb.',
    );
  }
  return parts.filter(
    part => !known.some(({ _id, layout }) => _id === part && layout === LAYOUT),
  );
}

const inShell = (name: string, call: string, args: readonly object[]): string =>
  `db.${name}.${call}(${args.map(value => JSON.stringify(value)).join(', ')});`;

/** The same steps as `make`, as a person types them in mongosh. */
export const stepsInShell = (part: Part): readonly string[] => [
  ...INDEXES[part].map(({ key, unique }) =>
    unique === undefined
      ? inShell(live(part), 'createIndex', [key])
      : inShell(live(part), 'createIndex', [key, { unique }]),
  ),
  inShell(LEDGER, 'updateOne', [
    { _id: part },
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

async function refuseTakenName(db: Store, part: Part): Promise<void> {
  const [taken] = await step(
    db.listCollections({ name: live(part) }, { nameOnly: true }).toArray(),
  );
  const [known] = (await readLedger(db)).filter(({ _id }) => _id === part);
  if (taken !== undefined && known === undefined) {
    throw new ConnectorError(
      'name_taken',
      `The database has a collection ${live(part)} that this tool did not make. Rename it.`,
    );
  }
}

/** Makes the live collection of a part, empty when it was not there. */
export async function make(db: Store, part: Part): Promise<void> {
  await refuseTakenName(db, part);
  const ledger = db.collection<Entry>(LEDGER);
  const record = async (layout: number): Promise<void> => {
    await step(
      ledger.updateOne({ _id: part }, { $set: { layout } }, { upsert: true }),
    );
  };
  // First, so that a run that is cut off here is known to be the tool's own.
  await record(0);
  await makeIndexes(db, part, live(part));
  await record(LAYOUT);
}

/** The year of the data of each part that has data. */
export async function liveYears(
  db: Store,
): Promise<Readonly<Partial<Record<Part, number>>>> {
  const known = await readLedger(db);
  return Object.fromEntries(
    known.flatMap(({ _id, year }) => (year === undefined ? [] : [[_id, year]])),
  );
}
