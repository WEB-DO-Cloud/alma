// Run from the candidate checkout. Embedded PostgreSQL only. No network, Docker or database URL.
const { PGlite } = require(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join } = require("node:path");
const { createHash } = require("node:crypto");
const hash = (s) => createHash("sha256").update(s).digest("hex");
const root = "packages/db/prisma/migrations";
const names = fs
  .readdirSync(root)
  .filter((n) => fs.existsSync(join(root, n, "migration.sql")))
  .sort();
const rows = async (db, q) => (await db.query(q)).rows;
const count = async (db, t) => (await rows(db, 'select count(*)::int as n from "' + t + '"'))[0].n;
async function main() {
  const db = new PGlite();
  console.log("engine", await rows(db, "select version()"));
  assert.equal((await rows(db, "select * from pg_tables where schemaname='public'")).length, 0);
  console.log("empty public schema");
  await db.exec(
    "CREATE TABLE _prisma_migrations (id text primary key, checksum text, migration_name text, started_at timestamptz, finished_at timestamptz, rolled_back_at timestamptz)",
  );
  const sums = [];
  let concurrent = 0;
  for (const n of names) {
    const text = fs.readFileSync(join(root, n, "migration.sql"), "utf8");
    if (/CREATE (UNIQUE )?INDEX CONCURRENTLY/i.test(text)) concurrent++;
    try {
      await db.exec(text);
      await db.query(
        "INSERT INTO _prisma_migrations (id,migration_name,checksum,started_at,finished_at) VALUES ($1,$1,$2,now(),now())",
        [n, hash(text)],
      );
      sums.push(n + " " + hash(text));
    } catch (e) {
      console.log(n);
      throw e;
    }
  }
  console.log(
    "SQL files",
    names.length,
    "concurrent index files",
    concurrent,
    "ordered checksums SHA256",
    hash(sums.join("\n")),
  );
  assert.equal(names.length, 487);
  assert.equal(await count(db, "_prisma_migrations"), 487);
  for (const t of [
    "user",
    "organization",
    "member",
    "spaces",
    "bots",
    "routines",
    "session",
    "mcp_servers",
  ])
    assert.equal(await count(db, t), 0, t);
  assert.equal(
    (await rows(db, "select * from pg_index where not indisready or not indisvalid")).length,
    0,
  );
  console.log(
    "empty user and tenant tables, no invalid indexes, public table count",
    (await rows(db, "select * from pg_tables where schemaname='public'")).length,
  );
  for (const id of ["a", "b"])
    await db.exec(`
 INSERT INTO "user"(id,name,email,"updatedAt") VALUES ('u${id}','Fixture','${id}@example.invalid',now());
 INSERT INTO organization(id,name,slug,"createdAt") VALUES ('o${id}','Fixture','fixture-${id}',now());
 INSERT INTO member(id,"organizationId","userId",role,"createdAt") VALUES ('m${id}','o${id}','u${id}','owner',now());
 INSERT INTO spaces(id,name,"organizationId") VALUES('s${id}','Fixture','o${id}');
 INSERT INTO bots(id,"userId","spaceId",name,color,"updatedAt") VALUES('b${id}','u${id}','s${id}','Fixture','#aaaaaa',now());
 INSERT INTO mcp_servers(id,"organizationId",slug,name,transport,"updatedAt","organizationWide") VALUES('srv${id}','o${id}','fixture-${id}','Fixture','http',now(),false);
 INSERT INTO organization_mcp_server_spaces VALUES ('srv${id}','s${id}');`);
  await db.exec("INSERT INTO spaces(id,name,\"organizationId\") VALUES ('sc','Other','oa')");
  await db.exec("SET ROLE rakazo_app");
  const role = (
    await rows(
      db,
      "select current_user,rolsuper,rolbypassrls from pg_roles where rolname=current_user",
    )
  )[0];
  assert.deepEqual(role, { current_user: "rakazo_app", rolsuper: false, rolbypassrls: false });
  console.log(role);
  for (const [user, space, expected] of [
    ["ua", "sa", "a"],
    ["ub", "sb", "b"],
    ["ua", "sb", null],
    ["ua", "sc", null],
    ["", "", null],
  ]) {
    await db.query(
      "SELECT set_config('app.user_id',$1,false),set_config('app.space_id',$2,false)",
      [user, space],
    );
    assert.deepEqual(
      await rows(db, "select id from mcp_servers"),
      expected ? [{ id: "srv" + expected }] : [],
    );
    assert.equal(
      (
        await db.query("UPDATE mcp_servers SET name='forbidden' WHERE id=$1", [
          expected === "b" ? "srva" : "srvb",
        ])
      ).affectedRows,
      0,
    );
  }
  await db.exec("RESET ROLE");
  console.log("MCP limited server isolation and denied updates passed");
  const dump = await db.dumpDataDir();
  await db.close();
  const restored = new PGlite({ loadDataDir: dump });
  for (const t of ["user", "organization", "bots", "mcp_servers"])
    assert.equal(await count(restored, t), 2);
  assert.equal(await count(restored, "spaces"), 3);
  await restored.close();
  console.log("synthetic snapshot reopen passed");
}
main().catch((e) => {
  console.error(e.message, e.detail, e.constraint, e.stack?.split("\n").slice(0, 4));
  process.exitCode = 1;
});
