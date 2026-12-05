import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { config } from '../config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const schemaPath = path.resolve(__dirname, '..', 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  const fresh = process.argv.includes('--fresh');

  const conn = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    multipleStatements: true,
    allowPublicKeyRetrieval: true,
  });
  try {
    if (fresh) {
      await conn.query('SET FOREIGN_KEY_CHECKS = 0');
      const [rows] = await conn.query('SHOW TABLES');
      for (const r of rows as any[]) {
        const name = Object.values(r)[0] as string;
        await conn.query(`DROP TABLE IF EXISTS \`${name}\``);
      }
      await conn.query('SET FOREIGN_KEY_CHECKS = 1');
      console.log('[migrate] dropped existing tables');
    }
    await conn.query(sql);
    console.log('[migrate] schema applied');
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error('[migrate] failed:', err);
  process.exit(1);
});