// Tests for the migration runner, using throwaway .sql fixture files in a temp directory.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';

async function freshDir(files) {
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'migrations-'));
  for (const [name, sql] of Object.entries(files)) {
    await fs.writeFile(path.join(dir, name), sql);
  }
  return dir;
}

async function recorded() {
  const { rows } = await pool.query('SELECT name FROM schema_migrations ORDER BY name');
  return rows.map((r) => r.name);
}

after(() => pool.end());

test('applies migrations in filename order and records them', async () => {
  const dir = await freshDir({
    '002_b.sql': 'ALTER TABLE t ADD COLUMN b int;',
    '001_a.sql': 'CREATE TABLE t (a int);',
  });
  assert.deepEqual(await runMigrations(pool, dir), ['001_a.sql', '002_b.sql']);
  assert.deepEqual(await recorded(), ['001_a.sql', '002_b.sql']);
});

test('second run applies nothing', async () => {
  const dir = await freshDir({ '001_a.sql': 'CREATE TABLE t (a int);' });
  await runMigrations(pool, dir);
  assert.deepEqual(await runMigrations(pool, dir), []);
});

test('a failing migration rolls back and is not recorded', async () => {
  const dir = await freshDir({
    '001_ok.sql': 'CREATE TABLE ok_t (id int);',
    '002_bad.sql': 'CREATE TABLE half (id int); SELECT * FROM does_not_exist;',
  });
  await assert.rejects(runMigrations(pool, dir), /002_bad\.sql/);
  assert.deepEqual(await recorded(), ['001_ok.sql']);
  const { rows } = await pool.query("SELECT to_regclass('public.half') AS t");
  assert.equal(rows[0].t, null);
});

test('ignores files that do not end in .sql', async () => {
  const dir = await freshDir({
    '001_a.sql': 'CREATE TABLE t (a int);',
    'notes.txt': 'not sql',
  });
  assert.deepEqual(await runMigrations(pool, dir), ['001_a.sql']);
});
