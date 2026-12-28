const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const db=new Map(),cache=new Map();
let locked=false,ok=true;
const ctx=vm.createContext({Date:class extends Date {static now(){return Date.UTC(2026,11,28,16,0,0)}},
 Utilities:{getUuid:()=>require('node:crypto').randomUUID()},
 PropertiesService:{getScriptProperties:()=>({getProperty:key=>db.get(key)??null,setProperty:(k,v)=>db.set(k,v)})},
 CacheService:{getScriptCache:()=>({get:k=>cache.get(k),put:(k,v,t)=>{assert(t>0&&t<=300);cache.set(k,v)}})},
 LockService:{getScriptLock:()=>({tryLock:()=>locked=ok,hasLock:()=>locked,releaseLock:()=>locked=false})},
 ContentService:{createTextOutput:s=>({setMimeType:()=>JSON.parse(s)}),MimeType:{JSON:'json'}}
});
vm.runInContext(fs.readFileSync('bot/_ops/Ballot.gs','utf8'),ctx);
function get(pathInfo=''){return ctx.doGet({parameter:{ballot:'1',trial:pathInfo?'1':''}})}
function post(ticket,choice='human',pathInfo=''){
 const contents=choice+':'+ticket;
 const result=ctx.doPost({postData:{type:'text/plain;charset=utf-8',contents},contentLength:contents.length,parameter:{trial:pathInfo?'1':''}});
 assert(!locked);return result
}
assert.equal(get().bot,0);
assert.equal(get().trend.length,0);
assert.equal(post('bad').error,'invalid');
const id=get('check').ticket;
assert.equal(post(id).error,'expired');
assert.equal(post(id,'bot','check').bot,1);
assert.equal(post(id,'human','check').vote,'bot');
assert.equal(get().bot,0);
const a=get(),b=get();
ok=false;assert.equal(post(a.ticket).error,'busy');ok=true;
assert.equal(post(a.ticket).human,1);assert.equal(post(a.ticket).human,1);
assert.equal(post(b.ticket,'bot').bot,1);
cache.clear();
assert.equal(get().human,1);assert.equal(get().bot,1);
assert.equal(post(a.ticket).error,'expired');
for(let i=0;i<58;i++)assert.equal(post(get().ticket).vote,'human');
assert.equal(post(get().ticket).error,'limit');
assert.equal(db.size,2);
for(const v of db.values()){
 const {trend,...counts}=JSON.parse(v);
 assert(Object.values(counts).every(Number.isSafeInteger));
 assert.equal(trend.length,1);
 assert(trend.every(point=>point.length===2 && point.every(Number.isSafeInteger)));
}
console.log('PASS valid votes, two clients, replay, invalid input, lock contention, test isolation, persistent totals, expiry, rate limit and aggregate-only storage');

const history={human:1,bot:3,trend:[]};
const start=Date.UTC(2026,11,28,21,0,0);
ctx.observe_(history,start);
assert.equal(history.trend[0][1],250);
history.human=3;
ctx.observe_(history,start+10000);
assert.equal(history.trend.length,1);
assert.equal(history.trend[0][1],500);
for(let i=1;i<=350;i++)ctx.observe_(history,start+300000*i);
assert.equal(history.trend.length,288);
assert(history.trend.every(([t,y],i)=>y===500 && (!i||t>history.trend[i-1][0])));
assert(Buffer.byteLength(JSON.stringify(history))<8000);
const legacy={human:7,bot:21,day:1,minute:1,daily:4,burst:2};
db.set('public',JSON.stringify(legacy));
cache.clear();
const old=get();
assert.equal(old.human,7);assert.equal(old.bot,21);
assert.deepEqual(JSON.parse(db.get('public')),legacy);
const next=post(old.ticket,'human');
assert.equal(next.human,8);assert.equal(next.bot,21);
assert.equal(next.trend.at(-1)[1],276);
assert.equal(post(old.ticket,'bot').human,8);
assert.equal(post(old.ticket,'bot').trend.length,next.trend.length);
assert(!JSON.stringify(next.trend).includes(old.ticket));
console.log("PASS legacy counts, no write on reads, isolated samples, rounding, replacement, unchanged intervals, bounded history");
