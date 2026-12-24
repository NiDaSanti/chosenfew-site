// Prayer Space storage.
//
// Prayers posted on the Prayer Space page are public. Only what is shown is
// stored: the prayer text (emails, phone numbers and links already removed)
// and, if the visitor chose, a name. New prayers are "approved" (shown) at
// once; "hidden" takes one down. Private prayer requests from the Contact page
// are never stored here.
//
// With DATABASE_URL set (Render Postgres) prayers are kept in Postgres.
// Without it (local development, tests) they are kept in memory and vanish
// when the server restarts.
const crypto = require('crypto');

const STATUSES = new Set(['pending', 'approved', 'hidden']);
const DEFAULT_LIST_LIMIT = 300;

function toPublic(row) {
	return {
		id: row.id,
		text: row.text,
		displayName: row.display_name || '',
		status: row.status,
		createdAt: new Date(row.created_at),
		prayedCount: Number(row.prayed_count) || 0
	};
}

function createMemoryStore() {
	const rows = new Map();

	return {
		kind: 'memory',
		async add({ text, displayName }) {
			const id = crypto.randomUUID();
			rows.set(id, {
				id,
				text,
				display_name: displayName || null,
				status: 'approved',
				created_at: new Date(),
				approved_at: new Date(),
				prayed_count: 0
			});
			return id;
		},
		async get(id) {
			const row = rows.get(id);
			return row ? toPublic(row) : null;
		},
		async setStatus(id, status) {
			const row = rows.get(id);
			if (!row) return false;
			row.status = status;
			if (status === 'approved' && !row.approved_at) row.approved_at = new Date();
			return true;
		},
		async remove(id) {
			return rows.delete(id);
		},
		async listApproved(limit = DEFAULT_LIST_LIMIT) {
			return [...rows.values()]
				.filter((row) => row.status === 'approved')
				.sort((a, b) => b.created_at - a.created_at)
				.slice(0, limit)
				.map(toPublic);
		},
		async addPrayed(id) {
			const row = rows.get(id);
			if (!row || row.status !== 'approved') return null;
			row.prayed_count += 1;
			return row.prayed_count;
		}
	};
}

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS prayers (
	id uuid PRIMARY KEY,
	text text NOT NULL,
	display_name text,
	status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'hidden')),
	created_at timestamptz NOT NULL DEFAULT now(),
	approved_at timestamptz,
	prayed_count integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS prayers_approved_idx ON prayers (created_at DESC) WHERE status = 'approved';
`;

function createPostgresStore(connectionString) {
	// Loaded only when a database is configured.
	const { Pool } = require('pg');
	const pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 30000 });
	pool.on('error', () => console.error('Prayer database connection error.'));

	let ready = null;
	const ensureTable = () => {
		if (!ready) {
			ready = pool.query(CREATE_TABLE_SQL).catch((error) => {
				ready = null; // try again on the next request
				throw error;
			});
		}
		return ready;
	};

	const query = async (sql, params) => {
		await ensureTable();
		return pool.query(sql, params);
	};

	return {
		kind: 'postgres',
		async add({ text, displayName }) {
			const id = crypto.randomUUID();
			await query(
				"INSERT INTO prayers (id, text, display_name, status, approved_at) VALUES ($1, $2, $3, 'approved', now())",
				[id, text, displayName || null]
			);
			return id;
		},
		async get(id) {
			const { rows } = await query('SELECT * FROM prayers WHERE id = $1', [id]);
			return rows[0] ? toPublic(rows[0]) : null;
		},
		async setStatus(id, status) {
			const { rowCount } = await query(
				"UPDATE prayers SET status = $2, approved_at = CASE WHEN $2 = 'approved' THEN COALESCE(approved_at, now()) ELSE approved_at END WHERE id = $1",
				[id, status]
			);
			return rowCount > 0;
		},
		async remove(id) {
			const { rowCount } = await query('DELETE FROM prayers WHERE id = $1', [id]);
			return rowCount > 0;
		},
		async listApproved(limit = DEFAULT_LIST_LIMIT) {
			const { rows } = await query(
				"SELECT * FROM prayers WHERE status = 'approved' ORDER BY created_at DESC LIMIT $1",
				[limit]
			);
			return rows.map(toPublic);
		},
		async addPrayed(id) {
			const { rows } = await query(
				"UPDATE prayers SET prayed_count = prayed_count + 1 WHERE id = $1 AND status = 'approved' RETURNING prayed_count",
				[id]
			);
			return rows[0] ? Number(rows[0].prayed_count) : null;
		}
	};
}

let store = null;

function getPrayerStore() {
	if (!store) {
		const url = (process.env.DATABASE_URL || '').trim();
		store = url ? createPostgresStore(url) : createMemoryStore();
	}
	return store;
}

// Tests: start from an empty in-memory store.
function resetPrayerStoreForTests() {
	store = createMemoryStore();
	return store;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isPrayerId(value) {
	return typeof value === 'string' && UUID_PATTERN.test(value);
}

module.exports = {
	STATUSES,
	getPrayerStore,
	resetPrayerStoreForTests,
	createMemoryStore,
	isPrayerId
};
