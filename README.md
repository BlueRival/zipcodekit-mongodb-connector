# MongoDB connector for Zipcode Kit

**Coming soon.** This package connects [Zipcode Kit](https://github.com/BlueRival/zipcodekit) to MongoDB.

## Collections

The collections are in the database that the address names, or in the database `zipcodekit` when it names none. Areas
are in square meters.

| Collection              | One document for                 | Fields                                                                 |
| ----------------------- | -------------------------------- | ---------------------------------------------------------------------- |
| `zipcodekit_points`     | each ZIP                         | `zip`, `lon`, `lat`, `landM2`, `waterM2`, `point` (GeoJSON)            |
| `zipcodekit_states`     | each ZIP in each of its states   | `zip`, `state` (`CO`), `fips` (`08`), `name`, `landM2`, `waterM2`      |
| `zipcodekit_counties`   | each ZIP in each of its counties | `zip`, `county` (`08059`), `name`, `state` (`CO`), `landM2`, `waterM2` |
| `zipcodekit_boundaries` | each ZIP                         | `zip`, `boundary` (GeoJSON)                                            |
| `zipcodekit_parts`      | each collection above            | What the connector remembers                                           |

A load writes new collections and then puts each one in the place of the old one in a single step. Indexes that you
add to these collections yourself are gone after the next load.

## Queries

These use the [Node.js driver](https://www.mongodb.com/docs/drivers/node/current/). `db` is the database.

Look up a ZIP:

```js
db.collection('zipcodekit_points').findOne({ zip });
```

All ZIPs in a state, such as `CO`:

```js
db.collection('zipcodekit_states').find({ state }).sort({ zip: 1 }).toArray();
```

ZIPs near a point, the nearest first:

```js
db.collection('zipcodekit_points')
  .find({
    point: {
      $nearSphere: {
        $geometry: { type: 'Point', coordinates: [lon, lat] },
        $maxDistance: meters,
      },
    },
  })
  .toArray();
```

The ZIP that holds a point:

```js
db.collection('zipcodekit_boundaries')
  .find({
    boundary: {
      $geoIntersects: {
        $geometry: { type: 'Point', coordinates: [lon, lat] },
      },
    },
  })
  .project({ zip: 1 })
  .toArray();
```

## License

MIT
