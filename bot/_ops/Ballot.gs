// Is Alexa a bot? Store only aggregates, vote shares and fixed-window limits.
// Cached one-use ballot tickets expire after five minutes. No account data.
function reply_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
function poll_(e) {
  if (!e.pathInfo && e.parameter.trial === '1' && Date.now() < Date.UTC(2026,11,30)) return 'trial';
  if (!e.pathInfo && !e.parameter.trial) return 'public';
  throw Error('Unknown poll');
}
function load_(key) {
  const raw = PropertiesService.getScriptProperties().getProperty(key);
  const p = raw === null ? {human:0,bot:0,day:0,minute:0,daily:0,burst:0} : JSON.parse(raw);
  if (!['human','bot','day','minute','daily','burst'].every(k => Number.isSafeInteger(p[k]) && p[k]>=0)) throw Error('Counter unavailable');
  // The initial public sample is a read-only observation from Dec 28, 20:01:26 UTC.
  // Never initialize counts from a chart or carry public history into the test poll.
  if (!Array.isArray(p.trend)) p.trend = key==='public' && p.human+p.bot ? [[1798488086,333]] : [];
  return p;
}
function observe_(p, now) {
  // Unix seconds and human tenths of a percent. One last observation per
  // active five-minute interval, bounded to stay inside one script property.
  const t=Math.floor(now/1000), pct=Math.round(1000*p.human/(p.human+p.bot));
  const points=p.trend.slice(-288);
  const last=points[points.length-1];
  if (last && Math.floor(last[0]/300)===Math.floor(t/300)) points.pop();
  points.push([t,pct]);
  p.trend=points.slice(-288);
}
function result_(p) {
  return {human:p.human,bot:p.bot,trend:p.trend};
}
function doGet(e) {
  try {
    const key = poll_(e), cache = CacheService.getScriptCache();
    const counts = cache.get(key);
    const data = counts ? JSON.parse(counts) : result_(load_(key));
    if (!counts) cache.put(key,JSON.stringify(data),8);
    if (e.parameter.ballot === '1') {
      data.ticket = Utilities.getUuid();
      cache.put(key+data.ticket,'ready',300);
    }
    return reply_(data);
  } catch (_) {return reply_({error:'busy'});}
}
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    if ((e.queryString && e.queryString!=='trial=1') || !e.postData || !/^text\/plain(?:;|$)/i.test(e.postData.type) ||
        !(e.contentLength > 0 && e.contentLength <= 100)) return reply_({error:'invalid'});
    const m = /^(human|bot):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(e.postData.contents);
    if (!m) return reply_({error:'invalid'});
    const key=poll_(e), choice=m[1].toLowerCase(), id=key+m[2];
    const cache=CacheService.getScriptCache();
    if (!cache.get(id)) return reply_({error:'expired'});
    if (!lock.tryLock(4000)) return reply_({error:'busy'});
    const token=cache.get(id);
    if (!token) return reply_({error:'expired'});
    if (token==='pending') return reply_({error:'uncertain'});
    if (token==='bot' || token==='human') return reply_({vote:token,...result_(load_(key))});
    if (token!=='ready') return reply_({error:'invalid'});
    if (cache.get(key+'limit')) return reply_({error:'limit'});
    const p=load_(key), now=Date.now(), minute=Math.floor(now/60000), day=Math.floor(minute/1440);
    if (p.minute!==minute) {p.minute=minute;p.burst=0;}
    if (p.day!==day) {p.day=day;p.daily=0;}
    if (p.burst >= (key==='trial'?10:60) || p.daily >= (key==='trial'?40:6500)) {
      cache.put(key+'limit','1',Math.ceil((60000-now%60000)/1000));
      return reply_({error:'limit'});
    }
    p[choice]++; p.burst++; p.daily++;
    observe_(p,now);
    cache.put(id,'pending',300);
    if (cache.get(id)!=='pending') return reply_({error:'busy'});
    PropertiesService.getScriptProperties().setProperty(key,JSON.stringify(p));
    cache.put(id,choice,300);
    cache.put(key,JSON.stringify(result_(p)),8);
    return reply_({vote:choice,...result_(p)});
  } catch (_) {return reply_({error:'uncertain'});}
  finally {if (lock.hasLock()) lock.releaseLock();}
}
