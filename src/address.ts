// What the address of the database says, for the loader and the client.

import type { MongoClientOptions } from 'mongodb';

const DEFAULT_NAME = 'zipcodekit';

/** The database in mongodb://user:password@host1,host2/name?options, or else zipcodekit. */
export const nameIn = (url: string): string =>
  /^[^:]+:\/\/[^/]+\/(?<name>[^?]+)/u.exec(url)?.groups?.['name'] ??
  DEFAULT_NAME;

/** The driver waits 30 seconds for a server. This is 10, unless the address says otherwise. */
export const optionsFor = (url: string): MongoClientOptions => ({
  appName: 'zipcodekit',
  ...(url.includes('serverSelectionTimeoutMS=')
    ? {}
    : { serverSelectionTimeoutMS: 10_000 }),
});
