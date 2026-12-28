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
for(const v of db.values())assert(Object.values(JSON.parse(v)).every(Number.isSafeInteger))
console.log('PASS valid votes, two clients, replay, invalid input, lock contention, test isolation, persistent totals, expiry, rate limit and aggregate-only storage');
