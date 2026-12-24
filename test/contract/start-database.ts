// Starts MongoDB in a container for the tests, and removes it afterwards.
// ZIPCODEKIT_TEST_URL names a server that is already running: its data is deleted.

import { execFileSync } from 'node:child_process';
import { MongoClient } from 'mongodb';

const IMAGE = 'mongo:8.0';

const docker = (...args: readonly string[]): string =>
  execFileSync('docker', args, { encoding: 'utf8' }).trim();

// The driver tries again until the server answers.
async function waitFor(url: string): Promise<void> {
  const client = new MongoClient(url, { serverSelectionTimeoutMS: 60_000 });
  await client.connect();
  await client.close();
}

export default async function setup(): Promise<() => void> {
  if (process.env['ZIPCODEKIT_TEST_URL'] !== undefined) {
    return () => {};
  }
  const id = docker(
    'run',
    '--detach',
    '--rm',
    '--publish=127.0.0.1::27017',
    IMAGE,
  );
  const url = `mongodb://${docker('port', id, '27017')}/`;
  await waitFor(url);
  process.env['ZIPCODEKIT_TEST_URL'] = url;
  return () => {
    docker('stop', id);
  };
}
