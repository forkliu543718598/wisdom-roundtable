import {DatabaseSync,type SQLInputValue} from 'node:sqlite';
import {readFileSync,mkdirSync} from 'node:fs';
export type Row=Record<string,any>;
export class Store{
 sqlite:DatabaseSync;
 constructor(path:string){
  if(path!==':memory:')mkdirSync('data',{recursive:true});
  this.sqlite=new DatabaseSync(path);
  this.sqlite.exec('PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;BEGIN IMMEDIATE');
  for(const [name,table] of [['0009_roundtable','roundtables'],['0010_roundtable_seats','roundtable_seats']]){
   if(!this.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",table))this.sqlite.exec(readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
  }
  this.sqlite.exec("UPDATE roundtables SET status='paused',error='服务重启，请检查发言后继续' WHERE status='running';COMMIT");
 }
 get(sql:string,...args:SQLInputValue[]){return this.sqlite.prepare(sql).get(...args) as Row|undefined}
 all(sql:string,...args:SQLInputValue[]){return this.sqlite.prepare(sql).all(...args) as Row[]}
 run(sql:string,...args:SQLInputValue[]){return this.sqlite.prepare(sql).run(...args)}
 close(){this.sqlite.close()}
}
export const openStore=(path='data/roundtable.db')=>new Store(path);
