#!/bin/sh
# The gate measures the source; this measures the tarball a consumer installs. It packs the built
# package, installs it into an empty project with its peers from npm, loads every entry by its
# published name as an ES module and as CommonJS, and opens a data process on a new file. Run it
# after `npm run build`. Network access is needed for the peers.
set -e

ROOT="$(pwd)"
TARBALL="$ROOT/$(npm pack --silent | tail -n 1)"
PEERS="$(node -p "Object.entries(require('./package.json').peerDependencies).map(([name, range]) => name + '@' + range).join(' ')")"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; rm -f "$TARBALL"' EXIT
cd "$WORK"
npm init -y >/dev/null
# shellcheck disable=SC2086
npm install --ignore-scripts --no-audit --no-fund --loglevel=error "$TARBALL" $PEERS

cat > check.cjs <<'JS'
const NAME = "@handijitcom/engine-trip-fleet-and-rental";

/** The same work on the entries of either format. */
module.exports = ({ pure, sqlite, react, sample, testing, resolve, format }) => {
  if (typeof react.TripProgram !== "function") throw new Error(`${format}: the react entry is broken`);
  if (sqlite.TRIP_MIGRATION_CHAIN.at(-1).name !== "trip") throw new Error(`${format}: the sqlite entry is broken`);
  if (!pure.TRIP_CHANNELS.all.includes("core.settings.get")) throw new Error(`${format}: the pure entry is broken`);
  if (typeof sample.RENTAL_SAMPLE !== "function") throw new Error(`${format}: the sample entry is broken`);
  const world = testing.createTestWorld();
  try {
    if (world.call("shell.firstRun").due !== true) throw new Error(`${format}: the testing entry is broken`);
  } finally {
    world.close();
  }
  // The Electron entries load only inside Electron: here they must resolve to their files.
  const extension = format === "ESM" ? "mjs" : "cjs";
  for (const entry of ["main", "preload"])
    if (!resolve(`${NAME}/${entry}`).replaceAll("\\", "/").endsWith(`/build/${entry}.${extension}`))
      throw new Error(`${format}: the ${entry} entry does not resolve`);
  console.log(`${NAME} and its entries: ${format} OK`);
};
JS
cat > esm.mjs <<'JS'
import check from "./check.cjs";
import * as pure from "@handijitcom/engine-trip-fleet-and-rental";
import * as react from "@handijitcom/engine-trip-fleet-and-rental/react";
import * as sqlite from "@handijitcom/engine-trip-fleet-and-rental/sqlite";
import * as sample from "@handijitcom/engine-trip-fleet-and-rental/sample";
import * as testing from "@handijitcom/engine-trip-fleet-and-rental/testing";

check({ pure, react, sqlite, sample, testing, resolve: (name) => import.meta.resolve(name), format: "ESM" });
JS
cat > cjs.cjs <<'JS'
require("./check.cjs")({
  pure: require("@handijitcom/engine-trip-fleet-and-rental"),
  react: require("@handijitcom/engine-trip-fleet-and-rental/react"),
  sqlite: require("@handijitcom/engine-trip-fleet-and-rental/sqlite"),
  sample: require("@handijitcom/engine-trip-fleet-and-rental/sample"),
  testing: require("@handijitcom/engine-trip-fleet-and-rental/testing"),
  resolve: require.resolve,
  format: "CJS",
});
JS
node esm.mjs
node cjs.cjs

# The one stylesheet: published, and every @import it makes resolves among the installed peers.
cat > styles.cjs <<'JS'
const { readFileSync } = require("node:fs");
const sheet = require.resolve("@handijitcom/engine-trip-fleet-and-rental/styles.css");
const imports = [...readFileSync(sheet, "utf8").matchAll(/^@import\s+"([^"]+)";/gm)].map((match) => match[1]);
if (imports.length === 0) throw new Error("styles.css imports nothing");
for (const specifier of imports) require.resolve(specifier);
console.log(`styles.css: ${imports.length} stylesheets resolve`);
JS
node styles.cjs
