// The connection, and what its failures mean.

import { type Db, MongoClient } from 'mongodb';
import { z } from 'zod';
import { ConnectorError, type ConnectorErrorCode } from 'zipcodekit';

/** The part of a database of the driver that is used here. */
export type Store = Pick<Db, 'collection' | 'listCollections'>;

export interface Database {
  readonly db: Store;
  close(): Promise<void>;
}

const DEFAULT_NAME = 'zipcodekit';
type Meaning = readonly [ConnectorErrorCode, string];
type Meanings = Readonly<Record<number, Meaning>>;

const DENIED: Meaning = [
  'denied',
  'MongoDB refuses the user or the password in ZIPCODEKIT_URL, or the user may not do this in the database.',
];

// By the error code of the server.
const MEANINGS: Meanings = {
  13: DENIED,
  18: DENIED,
  8000: DENIED,
};

const codeSchema = z.object({ code: z.number() });

// The same failure, in the words of the interface when it is an expected one.
function explain(error: Error, meanings: Meanings): Error {
  if (error.name === 'MongoServerSelectionError') {
    return new ConnectorError(
      'unreachable',
      'No MongoDB server answers at the address in ZIPCODEKIT_URL.',
      error,
    );
  }
  const { data } = codeSchema.safeParse(error);
  const meaning = data === undefined ? undefined : meanings[data.code];
  return meaning === undefined ? error : new ConnectorError(...meaning, error);
}

/** Runs a step, and explains its failure. Some codes mean something in this step only. */
export async function step<Result>(
  work: Promise<Result>,
  meanings: Meanings = {},
): Promise<Result> {
  return await work.catch((caught: Error) => {
    throw explain(caught, { ...MEANINGS, ...meanings });
  });
}

// mongodb://user:password@host1,host2/name?options
const nameIn = (url: string): string | undefined =>
  /^[^:]+:\/\/[^/]+\/(?<name>[^?]+)/u.exec(url)?.groups?.['name'];

/**
 * Connects to the database with this name, or else to the one in the address, or else to the
 * database zipcodekit there.
 */
export async function openDatabase(
  url: string,
  name?: string,
): Promise<Database> {
  const client = new MongoClient(url, {
    appName: 'zipcodekit',
    // The driver waits 30 seconds for a server unless the address says otherwise.
    ...(url.includes('serverSelectionTimeoutMS=')
      ? {}
      : { serverSelectionTimeoutMS: 10_000 }),
  });
  await step(client.connect());
  return {
    db: client.db(name ?? nameIn(url) ?? DEFAULT_NAME),
    async close() {
      await client.close();
    },
  };
}
