// What the client tests need to know of MongoDB. The tests are in the shared repository, the same for
// every database.

import { connect as connectLoader } from '../../src/connector.ts';
import { connect } from '../../src/index.ts';
import type { ClientTarget } from '../shared/client-tests.ts';
import { openTunnel } from '../shared/tunnel.ts';
import { addReader, inDatabase, target, url } from './target.ts';

const as = (user: string, password: string): string => {
  const address = new URL(url());
  address.username = user;
  address.password = password;
  return address.href;
};

export const clientTarget: ClientTarget = {
  connect,
  url,
  nowhere: 'mongodb://user:secret@127.0.0.1:1/?serverSelectionTimeoutMS=50',
  lacks: ['schema'],
  loader: async location => await connectLoader(url(), location),
  reset: async () => {
    await target.reset();
  },
  async addUser(rights) {
    await addReader(rights === 'read');
    return as('reader', 'reader');
  },
  // A view that cannot be read, in the place of the points.
  async breakPoints() {
    await inDatabase(async db => {
      await db.collection('zipcodekit_points').drop();
      await db.createCollection('zipcodekit_points', {
        viewOn: 'zipcodekit_states',
        pipeline: [{ $match: { $expr: { $divide: [1, 0] } } }],
      });
    });
  },
  async addForeignPoints() {
    await inDatabase(async db => {
      await db.createCollection('zipcodekit_points');
    });
  },
  tunnel: openTunnel,
};
