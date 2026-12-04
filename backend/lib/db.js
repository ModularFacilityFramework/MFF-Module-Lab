// Small helpers around this module's own database pool.

async function withConnection(pool, work) {
  const conn = await pool.getConnection();
  try {
    return await work(conn);
  } finally {
    conn.release();
  }
}

function withTransaction(pool, work) {
  return withConnection(pool, async (conn) => {
    await conn.beginTransaction();
    try {
      const result = await work(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  });
}

// Column names come from our own specs, never from a request.
async function insert(conn, table, values) {
  const columns = Object.keys(values);
  const result = await conn.query(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
    columns.map((column) => values[column])
  );
  return result.insertId;
}

async function update(conn, table, values, keyColumn, key) {
  const columns = Object.keys(values);
  if (columns.length === 0) return;
  await conn.query(
    `UPDATE ${table} SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE ${keyColumn} = ?`,
    [...columns.map((column) => values[column]), key]
  );
}

// A route handler that answers errors itself. An error carrying "status" is one
// we raised for the user; anything else is logged and answered in general words.
function handle(work, duplicateMessage) {
  return async (req, res) => {
    try {
      await work(req, res);
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message, ...err.extra });
      if (err.code === 'ER_DUP_ENTRY' && duplicateMessage) return res.status(409).json({ error: duplicateMessage });
      console.error(`[lab] ${req.method} ${req.originalUrl}:`, err);
      return res.status(500).json({ error: 'Something went wrong. Nothing was changed.' });
    }
  };
}

function fail(status, message, extra) {
  return Object.assign(new Error(message), { status, extra });
}

function parseId(text) {
  if (!/^[1-9]\d{0,9}$/.test(String(text))) throw fail(404, 'Not found');
  return Number(text);
}

module.exports = { withConnection, withTransaction, insert, update, handle, fail, parseId };
