// The collections, their indexes, and how a record becomes a document. A load writes new
// collections and puts them in the place of the live ones, so a change of the documents or the
// indexes is a new LAYOUT, and the next load brings it.

import type { Batch, Part } from 'zipcodekit';

/** The version of what is described here. */
export const LAYOUT = 1;

/** Where the connector keeps what it remembers: the layout and the year of each part. */
export const LEDGER = 'zipcodekit_parts';

/**
 * The collection that a load fills. A person cannot choose a name that starts like this, so it
 * is never the collection of anyone.
 */
export const loading = (part: Part): string => `zipcodekit_loading_${part}`;

interface Index {
  readonly key: Readonly<Record<string, 1 | '2dsphere'>>;
  readonly unique?: true;
}

export const INDEXES: Readonly<Record<Part, readonly Index[]>> = {
  points: [{ key: { zip: 1 }, unique: true }, { key: { point: '2dsphere' } }],
  states: [
    { key: { zip: 1, state: 1 }, unique: true },
    { key: { state: 1, zip: 1 } },
  ],
  counties: [
    { key: { zip: 1, county: 1 }, unique: true },
    { key: { county: 1, zip: 1 } },
  ],
  boundaries: [
    { key: { zip: 1 }, unique: true },
    { key: { boundary: '2dsphere' } },
  ],
};

/** The documents of the records of a batch. */
export function documentsOf(batch: Batch): object[] {
  if (batch.part === 'points') {
    return batch.records.map(record => ({
      ...record,
      point: { type: 'Point', coordinates: [record.lon, record.lat] },
    }));
  }
  if (batch.part === 'boundaries') {
    return batch.records.map(({ zip, geometry }) => ({
      zip,
      boundary: geometry,
    }));
  }
  return batch.records.map(record => ({ ...record }));
}
