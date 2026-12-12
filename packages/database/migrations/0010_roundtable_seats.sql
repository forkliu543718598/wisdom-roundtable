CREATE TABLE roundtable_probes(id TEXT PRIMARY KEY,provider TEXT,model TEXT,created INTEGER,first_ms INTEGER,total_ms INTEGER,actual TEXT,error TEXT);
CREATE TABLE roundtable_seats(room TEXT REFERENCES roundtables(id),seat TEXT,probe TEXT REFERENCES roundtable_probes(id),timeout INTEGER,state TEXT,phase INTEGER,started INTEGER,elapsed INTEGER,reason TEXT,PRIMARY KEY(room,seat));
