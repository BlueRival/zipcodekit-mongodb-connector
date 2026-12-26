// What the shared client asks of MongoDB. The driver keeps connections for many questions at once.

import { type Db, MongoClient } from 'mongodb';
import { z } from 'zod';
import { nameIn, optionsFor } from './address.ts';
import { readLedger } from './ledger.ts';
import { type Names, namesOf } from './names.ts';
import {
  ClientError,
  type ClientOptions,
  multiPolygonSchema,
  type Part,
  type Source,
  zipCountySchema,
  zipPointSchema,
  zipStateSchema,
} from './shared/index.ts';

// The error codes of the server for a user it does not know, or who may not do something.
const DENIED = new Set([13, 18, 8000]);
// A query that was still reading when a load put a new collection in the place of the old one.
const COLLECTION_SWITCHED = new Set([43, 175]);
const ATTEMPTS = 5;

// An error without a code has a meaning of its own.
const codeSchema = z.object({ code: z.number().catch(0) });
const codeOf = (error: Error): number => codeSchema.parse(error).code;

function explain(error: Error): Error {
  if (error.name === 'MongoServerSelectionError') {
    return new ClientError(
      'unreachable',
      'No MongoDB server answers at the address.',
      error,
    );
  }
  return DENIED.has(codeOf(error))
    ? new ClientError(
        'denied',
        'MongoDB refuses the user or the password, or the user may not read the database. Its owner can give them the role read.',
        error,
      )
    : error;
}

/** Asks, and asks again when the collection was switched meanwhile. */
export async function ask<Answer>(
  question: () => Promise<Answer>,
): Promise<Answer> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await question();
    } catch (caught) {
      const error = z.instanceof(Error).parse(caught);
      if (attempt === ATTEMPTS || !COLLECTION_SWITCHED.has(codeOf(error))) {
        throw explain(error);
      }
    }
  }
}

// The layouts of the collections that the questions below read.
const NEEDS: Readonly<Record<Part, number>> = {
  points: 1,
  states: 1,
  counties: 1,
  boundaries: 1,
};

// MongoDB takes the distance as an angle. This is a little more than asked for, and the client
// drops what is too far.
const MARGIN = 1.001;
const EARTH_RADIUS_KM = 6371.0088;

type Find = <Row extends z.ZodType>(
  row: Row,
  part: Part,
  filter: object,
) => Promise<readonly z.output<Row>[]>;

const findIn =
  (db: Readonly<Pick<Db, 'collection'>>, { tables }: Names): Find =>
  async (row, part, filter) =>
    await ask(async () =>
      z
        .array(row)
        .parse(await db.collection(tables[part]).find(filter).toArray()),
    );

const zipSchema = z.object({ zip: z.string() });
const boundarySchema = z.object({ boundary: multiPolygonSchema });

async function zipsOf(
  rows: Promise<readonly z.output<typeof zipSchema>[]>,
): Promise<readonly string[]> {
  return (await rows).map(({ zip }) => zip);
}

type Reads = Omit<Source, 'needs' | 'loaded' | 'close'>;

const reads = (find: Find): Reads => ({
  points: async zips =>
    await find(zipPointSchema, 'points', { zip: { $in: zips } }),
  async pointsNear({ lon, lat }, kilometers) {
    const angle = Math.min((kilometers / EARTH_RADIUS_KM) * MARGIN, Math.PI);
    return await find(zipPointSchema, 'points', {
      point: { $geoWithin: { $centerSphere: [[lon, lat], angle] } },
    });
  },
  states: async zip => await find(zipStateSchema, 'states', { zip }),
  inState: async state => await zipsOf(find(zipSchema, 'states', { state })),
  counties: async zip => await find(zipCountySchema, 'counties', { zip }),
  inCounty: async county =>
    await zipsOf(find(zipSchema, 'counties', { county })),
  containing: async ({ lon, lat }) =>
    await zipsOf(
      find(zipSchema, 'boundaries', {
        boundary: {
          $geoIntersects: {
            $geometry: { type: 'Point', coordinates: [lon, lat] },
          },
        },
      }),
    ),
  async boundary(zip) {
    const [found] = await find(boundarySchema, 'boundaries', { zip });
    return found?.boundary;
  },
});

/** Makes the driver ready. It connects at the first question. */
export function openSource({ url, database, ...rest }: ClientOptions): Source {
  const names = namesOf(rest);
  const client = new MongoClient(url, optionsFor(url));
  const db = client.db(database ?? nameIn(url));
  return {
    needs: NEEDS,
    async loaded() {
      const known = await ask(async () => await readLedger(db, names));
      return Object.fromEntries(
        known.flatMap(({ part, layout, year }) =>
          year === undefined ? [] : [[part, { layout, year }]],
        ),
      );
    },
    ...reads(findIn(db, names)),
    close: async () => {
      await client.close();
    },
  };
}
