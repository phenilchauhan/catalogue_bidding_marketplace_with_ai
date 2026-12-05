import mysql, { type Pool, type PoolConnection, type ResultSetHeader } from 'mysql2/promise';
import { config } from './config.js';

/**
 * One connection pool for the whole process.
 * `timezone: 'Z'` + `DATETIME(3)` columns keeps every timestamp unambiguous
 * (all server-side comparisons also use UTC_TIMESTAMP, never the local clock).
 */
export const pool: Pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  waitForConnections: true,
  connectionLimit: config.db.connectionLimit,
  queueLimit: 0,
  timezone: 'Z',
  supportBigNumbers: true,
  dateStrings: false,
  charset: 'utf8mb4_general_ci',
  allowPublicKeyRetrieval: true,
});

export type Db = Pool | PoolConnection;

/** Run `fn` inside a transaction, rolling back on any throw. */
export async function withTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (error) {
    try {
      await conn.rollback();
    } catch {
      /* connection already gone — the original error is what matters */
    }
    throw error;
  } finally {
    conn.release();
  }
}

export function affectedRows(result: unknown): number {
  return (result as ResultSetHeader).affectedRows ?? 0;
}

export async function closePool(): Promise<void> {
  await pool.end();
}
