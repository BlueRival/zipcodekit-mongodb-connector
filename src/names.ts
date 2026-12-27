// The names of the live collections, from what the person chose.

import type { Destination } from 'zipcodekit';
import { ClientError, type Part } from './shared/index.ts';

export interface Names {
  /** The name of the collection of each part. */
  readonly tables: Readonly<Record<Part, string>>;
  /** What the ledger calls the collection of a part. */
  readonly key: (part: Part) => string;
}

export function namesOf({ schema, tables: chosen = {} }: Destination): Names {
  if (schema !== undefined) {
    throw new ClientError(
      'not_supported',
      'MongoDB has no schemas. Leave the schema out.',
    );
  }
  return {
    tables: {
      points: 'zipcodekit_points',
      states: 'zipcodekit_states',
      counties: 'zipcodekit_counties',
      boundaries: 'zipcodekit_boundaries',
      ...chosen,
    },
    key: part =>
      chosen[part] === undefined ? part : `${part}=${chosen[part]}`,
  };
}
