import test from 'node:test';
import assert from 'node:assert/strict';
import {openStore} from '../packages/database/src/index.js';
import {runPanel} from '../services/orchestrator/src/roundtable.js';
test('slow chair leaves, replacement finishes and missing vote is excluded',async()=>{
 const db=openStore(':memory:');
 try{
 db.run("INSERT INTO roundtables(id,topic,seats,status,created,deadline) VALUES('r','test',3,'running',?,?)",Date.now(),Date.now()+300000);
 for(const seat of ['A','B','C']){
 db.run("INSERT INTO roundtable_probes VALUES(?,'Codex',?,?,100,200,'test',NULL)",seat,seat,Date.now());
 db.run("INSERT INTO roundtable_seats VALUES('r',?,?,60,'ready',0,NULL,NULL,NULL)",seat,seat);
 }
 let fail=false;
 await runPanel(db,'r',new AbortController().signal,async({model},prompt)=>{
 if(model==='A'&&prompt.includes('主持讨论')){fail=true;throw Error('timeout')}
 assert.ok(!(fail&&model==='A'));
 return {text:'测试回复 评分：8/10',first_ms:50,total_ms:80,actual:model,thread:'t',turn:'v'}
 });
 assert.equal(db.get("SELECT state FROM roundtable_seats WHERE seat='A'")?.state,'left');
 assert.equal(db.get('SELECT model FROM roundtable_turns WHERE phase=4')?.model,'B');
 assert.equal(db.all('SELECT * FROM roundtable_turns WHERE phase=3').length,2);
 assert.equal(db.get('SELECT status FROM roundtables')?.status,'done');
 db.run("DELETE FROM roundtable_turns WHERE phase>0");
 db.run("UPDATE roundtables SET status='running'");
 await runPanel(db,'r',new AbortController().signal,async()=>{throw Error('offline')});
 assert.match(db.get('SELECT body FROM roundtable_turns WHERE phase=4')?.body,/记录式纪要/);
 }finally{db.close()}
});
