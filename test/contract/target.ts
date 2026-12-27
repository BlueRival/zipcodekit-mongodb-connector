// The real database, as the test kit of the core wants it. The queries are those of the
// README, so what people copy from there is what is tested.

import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { type Db, MongoClient, MongoServerError } from 'mongodb';
import { z } from 'zod';
import { PARTS, type Tables } from 'zipcodekit';
import type { Queries, TestTarget } from 'zipcodekit/test-kit';
import { connect } from '../../src/connector.ts';

const METERS = 1000;

export const url = (): string =>
  z.string().parse(process.env['ZIPCODEKIT_TEST_URL']);

const [zipQuery, stateQuery, nearQuery, atQuery] = z
  .tuple([z.string(), z.string(), z.string(), z.string()])
  .parse(
    Array.from(
      readFileSync('README.md', 'utf8').matchAll(/```js\n(?<code>[^`]+)```/gu),
      match => match.groups?.['code'],
    ),
  );

type UsedOfDb = 'collection' | 'createCollection' | 'dropDatabase';

/** Does something in the database on a connection of its own, as another program would. */
export async function inDatabase<Result>(
  work: (db: Readonly<Pick<Db, UsedOfDb>>) => Promise<Result>,
): Promise<Result> {
  const client = new MongoClient(url());
  try {
    return await work(client.db('zipcodekit'));
  } finally {
    await client.close();
  }
}

const NO_SUCH_USER = 11;

/** Adds the user reader, who may read the database or do nothing. */
export async function addReader(mayRead: boolean): Promise<void> {
  const client = new MongoClient(url());
  try {
    const admin = client.db('admin');
    await admin
      .command({ dropUser: 'reader' })
      .catch((error: Readonly<Error>) => {
        if (!(
          error instanceof MongoServerError && error.code === NO_SUCH_USER
        )) {
          throw error;
        }
      });
    await admin.command({
      createUser: 'reader',
      pwd: 'reader',
      roles: mayRead ? [{ role: 'read', db: 'zipcodekit' }] : [],
    });
  } finally {
    await client.close();
  }
}

const COLLECTION_SWITCHED = 175;

// MongoDB ends a query that still runs when its collection switches. The README tells an app
// to run it again, and so does this. Any other error is a failure.
async function askAgainAfterSwitch<Result>(
  ask: () => Promise<Result>,
): Promise<Result> {
  for (;;) {
    try {
      return await ask();
    } catch (error) {
      if (
        !(error instanceof MongoServerError) ||
        error.code !== COLLECTION_SWITCHED
      ) {
        throw error;
      }
    }
  }
}

// Runs a query of the README with these values for its variables.
const run = async <Schema extends z.ZodType>(
  schema: Schema,
  code: string,
  values: Readonly<Record<string, string | number>>,
): Promise<z.output<Schema>> =>
  await inDatabase(
    async db =>
      await askAgainAfterSwitch(async () =>
        schema.parse(await runInNewContext(code, { ...values, db })),
      ),
  );

const zipsSchema = z
  .array(z.object({ zip: z.string() }))
  .transform(found => found.map(({ zip }) => zip));

const placeSchema = z
  .object({ lon: z.number(), lat: z.number() })
  .nullable()
  .transform(place => place ?? undefined);

// The query of the README, asked of collections with other names.
const withTables = (query: string, tables: Tables): string =>
  PARTS.reduce(
    (text, part) =>
      text.replaceAll(
        `zipcodekit_${part}`,
        tables[part] ?? `zipcodekit_${part}`,
      ),
    query,
  );

const queriesOf = (tables: Tables): Queries => ({
  zip: async zip =>
    await run(placeSchema, withTables(zipQuery, tables), { zip }),
  inState: async state =>
    await run(zipsSchema, withTables(stateQuery, tables), { state }),
  near: async ({ lon, lat }, kilometers) =>
    await run(zipsSchema, withTables(nearQuery, tables), {
      lon,
      lat,
      meters: kilometers * METERS,
    }),
  at: async ({ lon, lat }) =>
    await run(zipsSchema, withTables(atQuery, tables), { lon, lat }),
});

export const target: TestTarget = {
  connect: async destination => await connect(url(), destination),
  async reset() {
    await inDatabase(async db => await db.dropDatabase());
  },
  async markNewer() {
    await inDatabase(
      async db =>
        await db
          .collection('zipcodekit_parts')
          .updateMany({}, { $set: { layout: 1000 } }),
    );
  },
  queries: queriesOf({}),
  queriesOf,
};
