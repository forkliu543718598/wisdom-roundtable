CREATE TABLE IF NOT EXISTS roundtables(
 id TEXT PRIMARY KEY, topic TEXT NOT NULL, seats INTEGER NOT NULL, status TEXT NOT NULL,
 created INTEGER NOT NULL, deadline INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', error TEXT, mixed INTEGER DEFAULT 0, finish INTEGER DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS one_roundtable ON roundtables(status) WHERE status='running';
CREATE TABLE IF NOT EXISTS roundtable_turns(
 room TEXT REFERENCES roundtables(id), phase INTEGER, seat TEXT, body TEXT, score INTEGER,
 thread TEXT, turn TEXT, model TEXT, created INTEGER, PRIMARY KEY(room,phase,seat)
);
