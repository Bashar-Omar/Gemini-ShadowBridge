import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,mkdirSync,openSync,closeSync,unlinkSync} from 'node:fs';
import {join,isAbsolute,resolve,relative,sep} from 'node:path';
import {homedir} from 'node:os';
export function dataDirectory(){
 const dir=process.env.SHADOWBRIDGE_DATA_DIR??join(process.env.LOCALAPPDATA??join(homedir(),'.local','share'),'GeminiShadowBridge');
 if(!isAbsolute(dir))throw new Error('Data directory must be absolute.');
 const delta=relative(resolve(process.cwd()),resolve(dir));
 if(delta===''||(!delta.startsWith('..'+sep)&&delta!=='..'&&!isAbsolute(delta)))throw new Error('Use a private data directory outside the checkout.');
 return dir;
}
export function lockDirectory(dir:string){
 mkdirSync(dir,{recursive:true,mode:0o700});
 const path=join(dir,'instance.lock');const fd=openSync(path,'wx',0o600);
 return ()=>{closeSync(fd);unlinkSync(path);};
}
export function openDatabase(path:string){
 const db=new DatabaseSync(path);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY,checksum TEXT NOT NULL,applied_at TEXT NOT NULL)');
 const migrations=['001_init.sql','002_manual_jobs.sql','003_assets.sql','004_developer_api.sql'];
 try{
 db.exec('BEGIN IMMEDIATE');
 for(const [index,file] of migrations.entries()){
  const number=index+1;
  const sql=readFileSync(new URL('../../migrations/'+file,import.meta.url),'utf8');
  const checksum=createHash('sha256').update(sql).digest('hex');
  const previous=db.prepare('SELECT checksum FROM schema_migrations WHERE version=?').get(number);
  if(previous&&previous.checksum!==checksum)throw new Error('Migration checksum mismatch: '+number);
  if(!previous){db.exec(sql);db.prepare('INSERT INTO schema_migrations VALUES(?,?,?)').run(number,checksum,new Date().toISOString());}
 }
 const latest=db.prepare('SELECT MAX(version) AS n FROM schema_migrations').get();
 if(Number(latest?.n)>migrations.length)throw new Error('Database is newer than this application.');
 db.exec('COMMIT');return db;
 }catch(e){db.exec('ROLLBACK');db.close();throw e;}
}
