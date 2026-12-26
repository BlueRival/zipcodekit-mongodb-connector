# @zipcodekit/mongodb

<img src="https://bluerival.com/oss/zipcodekit/_assets/_mascot/icon_center_300.png" alt="The zipcodekit homing pigeon" width="180" align="right">

[![Release](https://github.com/BlueRival/zipcodekit-mongodb-connector/actions/workflows/release.yml/badge.svg)](https://github.com/BlueRival/zipcodekit-mongodb-connector/actions/workflows/release.yml)
[![codecov](https://codecov.io/gh/BlueRival/zipcodekit-mongodb-connector/branch/main/graph/badge.svg)](https://codecov.io/gh/BlueRival/zipcodekit-mongodb-connector)
[![Quality Gate Status](https://sonarqube.us/api/project_badges/measure?project=BlueRival_zipcodekit-mongodb-connector&metric=alert_status)](https://sonarqube.us/summary/new_code?id=BlueRival_zipcodekit-mongodb-connector)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/BlueRival/zipcodekit-mongodb-connector/badge)](https://scorecard.dev/viewer/?uri=github.com/BlueRival/zipcodekit-mongodb-connector)
[![Socket Badge](https://badge.socket.dev/npm/package/@zipcodekit/mongodb)](https://badge.socket.dev/npm/package/@zipcodekit/mongodb)

**Zipcode Kit loads US ZIP codes into MongoDB and keeps the old data live until the new data is ready.**

[Documentation](https://bluerival.com/oss/zipcodekit/mongodb) &middot; [Change log](https://github.com/BlueRival/zipcodekit-mongodb-connector/blob/main/CHANGELOG.md)

With the MongoDB connector for [Zipcode Kit](https://github.com/BlueRival/zipcodekit), your app can look up
ZIP codes in the same database it already uses.

If you're new to ZIP codes, read [how US ZIP codes work](https://bluerival.com/oss/zipcodekit/zip-codes).

- **Locations.** Each ZIP code has a longitude and latitude.
- **States.** You can list every ZIP code in a state.
- **Counties.** You get every county each ZIP code covers.
- **Boundaries.** You can load the shapes of the ZIP code areas to find which one contains a point.

<br clear="right">

## Install

```sh
npm install zipcodekit @zipcodekit/mongodb
```

You need MongoDB and Node.js 22 or newer. On Node.js 22, use 22.24 or newer, because the MongoDB driver needs it.

The connector comes with the `mongodb` driver. It has no command of its own. The `zipcodekit` command loads
the connector when you use `--to mongodb`.

The first two numbers of the connector's version must match those of `zipcodekit`. For example, use
`@zipcodekit/mongodb` `0.2.x` with `zipcodekit` `0.2.x`.

## Quick start

```sh
ZIPCODEKIT_URL='mongodb://user:password@localhost:27017/mydatabase' npx zipcodekit load --to mongodb
# You now have the points, states and counties in mydatabase.
```

If you want to find ZIP codes near a point, you already have what you need. To find which ZIP code contains
the point, you'll also need the boundaries. The download is 326 MB.

```sh
export ZIPCODEKIT_URL='mongodb://user:password@localhost:27017/mydatabase'
npx zipcodekit load --to mongodb --include points,states,counties,boundaries
```

To see what Zipcode Kit would run to create or update the collections and indexes, set `ZIPCODEKIT_URL`
to your database address and run `plan`. The command changes nothing.

```sh
npx zipcodekit plan --to mongodb
```

## Collections

By default, Zipcode Kit uses the database named in `ZIPCODEKIT_URL`. If the address doesn't name a
database, the default is `zipcodekit`.

The default collection names start with `zipcodekit_`. The land and water areas are in square meters.

| Collection              | One document for                 | Fields                                                                 |
| ----------------------- | -------------------------------- | ---------------------------------------------------------------------- |
| `zipcodekit_points`     | each ZIP                         | `zip`, `lon`, `lat`, `landM2`, `waterM2`, `point` (GeoJSON)            |
| `zipcodekit_states`     | each ZIP in each of its states   | `zip`, `state` (`CO`), `fips` (`08`), `name`, `landM2`, `waterM2`      |
| `zipcodekit_counties`   | each ZIP in each of its counties | `zip`, `county` (`08059`), `name`, `state` (`CO`), `landM2`, `waterM2` |
| `zipcodekit_boundaries` | each ZIP                         | `zip`, `boundary` (GeoJSON)                                            |
| `zipcodekit_parts`      | each collection above            | What the connector remembers                                           |

Running the same `load` command again never creates duplicates. Zipcode Kit refuses a second load while
one is running.

Zipcode Kit builds new collections while your app reads the old ones. Once the new collections are
complete, Zipcode Kit sends MongoDB all the switch requests together.

MongoDB can only switch one collection at a time. In our tests on one machine, the first and last
switches were at most 4 milliseconds apart. In that time, your app can read new data from one
collection and old data from another.

A query on one collection returns either the old data or the new data, never a mix. Any query still
running when its collection switches can fail. The error is a `MongoServerError` with code 175
(`QueryPlanKilled`). We saw this error on a query for just a few hundred documents. In our tests,
looking up one ZIP code by index never failed. The driver doesn't retry the query. Your app has to
catch the error and run the query again from the start. It then gets the new data.

**The next load removes any fields or indexes you added to these collections.**

## Choose where the data goes

Both `load` and `plan` let you choose the database and collection names. Use `--database` to override
the database name in `ZIPCODEKIT_URL`. If the database doesn't exist, MongoDB creates it during the load.

Use `--tables` to name your collections. For example, you can put the coordinates in `zip_points`
and the states in `zip_states` in a database called `maps`.

```sh
npx zipcodekit load --to mongodb --database maps \
  --tables points=zip_points,states=zip_states
```

Each part you leave out of `--tables` keeps its default name. Here, MongoDB stores the counties in
`zipcodekit_counties`.

Separate the `part=name` pairs with commas. If you use `--include`, every part you name in `--tables`
must also appear in `--include`.

Database and collection names can contain letters, digits, underscores and hyphens. Start each name with
a letter or an underscore. Collection names you choose can have up to 48 characters and can't start
with `zipcodekit`.

Zipcode Kit records what it loaded in `zipcodekit_parts`. If a collection already exists and Zipcode Kit
didn't create it for that part, the command stops and leaves the collection alone.

Use the same options for each update. If you choose new names, Zipcode Kit creates new collections
and leaves the old ones alone.

## Queries

The queries below use the default collection names. Substitute the names you chose with `--tables`.
For example, replace `zipcodekit_points` with `zip_points`.

In `mongosh`, a collection name with a hyphen needs `getCollection`. For example, use
`db.getCollection('zip-points')` for a collection called `zip-points`.

The examples use the [Node.js driver](https://www.mongodb.com/docs/drivers/node/current/). `db` is the database
where you loaded the ZIP codes. We run all four queries against a real MongoDB in the connector's tests.

Look up a ZIP code by its five digits.

```js
db.collection('zipcodekit_points').findOne({ zip });
```

List every ZIP code in a state. Set `state` to the state's two-letter code, such as `CO`.

```js
db.collection('zipcodekit_states').find({ state }).sort({ zip: 1 }).toArray();
```

Find ZIP codes near a point, nearest first. Give the longitude first, then the latitude. Set `meters` to
the farthest you want to search.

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

Find the ZIP code that contains a point. This is the only one of the four queries that needs the boundaries.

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

## Versions and Support

| Version | Branch | What to expect                                      |
| ------- | ------ | --------------------------------------------------- |
| `0.x`   | `main` | A minor release may change how you use Zipcode Kit. |

## Contribute

[CONTRIBUTING.md](https://github.com/BlueRival/zipcodekit-mongodb-connector/blob/main/CONTRIBUTING.md)
covers how to build and test the connector, how to open a pull request, who may merge it and how we release a change.

## Security

Report a vulnerability privately as described in
[SECURITY.md](https://github.com/BlueRival/zipcodekit-mongodb-connector/blob/main/SECURITY.md).

## License

MIT. See [LICENSE](https://github.com/BlueRival/zipcodekit-mongodb-connector/blob/main/LICENSE).
