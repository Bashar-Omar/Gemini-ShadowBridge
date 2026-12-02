import test from 'node:test';import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {openDatabase} from '../src/infrastructure/database.ts';
test('upgrade existing migration 002 database without altering original data',()=>{
 const dir=mkdtempSync(join(tmpdir(),'sb-upgrade-')),path=join(dir,'db.sqlite');let db=new DatabaseSync(path);
 try{
 db.exec('PRAGMA foreign_keys=ON; CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,checksum TEXT NOT NULL,applied_at TEXT NOT NULL)');
 const at='2026-12-01T00:00:00.000Z';
 for(const [i,file] of ['001_init.sql','002_manual_jobs.sql'].entries()){
  const sql=readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8');db.exec(sql);db.prepare('INSERT INTO schema_migrations VALUES(?,?,?)').run(i+1,createHash('sha256').update(sql).digest('hex'),at);
 }
 db.prepare('INSERT INTO projects(id,name,created_at,updated_at) VALUES(?,?,?,?)').run('p','Existing project',at,at);
 db.prepare('INSERT INTO chats(id,project_id,title,created_at,updated_at) VALUES(?,?,?,?,?)').run('c','p','Existing chat',at,at);
 db.prepare('INSERT INTO instruction_versions VALUES(?,?,?,?,?)').run('i','p',1,'Original instructions',at);
 db.prepare('INSERT INTO drafts(chat_id,text,updated_at) VALUES(?,?,?)').run('c','Existing draft',at);
 db.prepare('INSERT INTO context_packets(id,chat_id,instruction_version_id,through_sequence,content,sha256,omitted,created_at) VALUES(?,?,?,?,?,?,?,?)').run('packet','c','i',0,'Old packet',createHash('sha256').update('Old packet').digest('hex'),0,at);
 db.close();db=openDatabase(path);
 assert.equal(db.prepare('SELECT name FROM projects WHERE id=?').get('p')?.name,'Existing project');
 assert.equal(db.prepare('SELECT text FROM drafts WHERE chat_id=?').get('c')?.text,'Existing draft');
 assert.equal(db.prepare('SELECT content FROM context_packets WHERE id=?').get('packet')?.content,'Old packet');
 assert.equal(db.prepare('SELECT manifest_json FROM context_packets WHERE id=?').get('packet')?.manifest_json,'[]');
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM schema_migrations').get()?.n,4);
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
