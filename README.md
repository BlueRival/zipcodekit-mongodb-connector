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
`@zipcodekit/mongodb` `0.1.x` with `zipcodekit` `0.1.x`.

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

Zipcode Kit puts its collections in the database named in `ZIPCODEKIT_URL`. If you leave out the database name,
Zipcode Kit uses `zipcodekit`.

Every collection name starts with `zipcodekit_`. The land and water areas are in square meters.

| Collection              | One document for                 | Fields                                                                 |
| ----------------------- | -------------------------------- | ---------------------------------------------------------------------- |
| `zipcodekit_points`     | each ZIP                         | `zip`, `lon`, `lat`, `landM2`, `waterM2`, `point` (GeoJSON)            |
| `zipcodekit_states`     | each ZIP in each of its states   | `zip`, `state` (`CO`), `fips` (`08`), `name`, `landM2`, `waterM2`      |
| `zipcodekit_counties`   | each ZIP in each of its counties | `zip`, `county` (`08059`), `name`, `state` (`CO`), `landM2`, `waterM2` |
| `zipcodekit_boundaries` | each ZIP                         | `zip`, `boundary` (GeoJSON)                                            |
| `zipcodekit_parts`      | each collection above            | What the connector remembers                                           |

Your app keeps reading the old collections until Zipcode Kit finishes loading the new data. Zipcode Kit
refuses a second load while one is running.

MongoDB switches to the new collections one at a time. During the switch, your app can read new data from
one collection and old data from another.

**Any indexes you add to these collections yourself are gone after the next load.**

## Queries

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
