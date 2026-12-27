// Starts MongoDB in a container for the tests, and removes it afterwards.
// ZIPCODEKIT_TEST_URL names a server that is already running: its data is deleted.

import { execFileSync } from 'node:child_process';
import { MongoClient } from 'mongodb';

const IMAGE = 'mongo:8.0';
const PASSWORD = 'zipcodekit';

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
    // With an administrator, the server checks what a user may do.
    '--env=MONGO_INITDB_ROOT_USERNAME=admin',
    `--env=MONGO_INITDB_ROOT_PASSWORD=${PASSWORD}`,
    '--publish=127.0.0.1::27017',
    IMAGE,
  );
  const url = `mongodb://admin:${PASSWORD}@${docker('port', id, '27017')}/?authSource=admin`;
  await waitFor(url);
  process.env['ZIPCODEKIT_TEST_URL'] = url;
  return () => {
    docker('stop', id);
  };
}
