import Fastify from 'fastify';
import {build} from 'esbuild';
import {readFileSync} from 'node:fs';
import {registerRoundtables} from './services/api/src/roundtable.js';
import {startRoundtables} from './services/orchestrator/src/roundtable.js';
import {openStore} from './packages/database/src/index.js';
const app=Fastify({bodyLimit:32768});
const port=Number(process.env.PORT||3220);
const hosts=['127.0.0.1:'+port,'localhost:'+port];
app.addHook('onRequest',async(req,reply)=>{
 if(!hosts.includes(req.headers.host||'')||req.headers.origin&&!hosts.some(h=>req.headers.origin==='http://'+h)||req.headers['sec-fetch-site']==='cross-site')return reply.code(403).send({message:'只允许本机同源请求'});
 reply.header('X-Content-Type-Options','nosniff').header('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; object-src 'none'");
});
const assets=await build({entryPoints:['main.tsx'],bundle:true,write:false,minify:true,jsx:'automatic',outfile:'app.js',define:{'process.env.NODE_ENV':'"production"'}});
app.get('/',async(_,reply)=>reply.type('text/html; charset=utf-8').send('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>智慧圆桌</title><link rel="stylesheet" href="/app.css"><main id="root"></main><script src="/app.js"></script></html>'));
for(const asset of assets.outputFiles){
 const css=asset.path.endsWith('.css');
 app.get(css?'/app.css':'/app.js',async(_,reply)=>reply.type(css?'text/css':'text/javascript').send(Buffer.from(asset.contents)));
}
for(const file of ['roundtable-flow.svg','roundtable-guide.svg','roundtable-example.png'])app.get('/'+file,async(_,reply)=>reply.type(file.endsWith('svg')?'image/svg+xml':'image/png').send(readFileSync('public/'+file)));
const db=openStore();
registerRoundtables(app,db);
await app.listen({host:'127.0.0.1',port});
startRoundtables(db);
console.log('http://127.0.0.1:'+port);
