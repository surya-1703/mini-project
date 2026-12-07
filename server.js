const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { GoogleGenAI } = require('@google/genai');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
try { process.loadEnvFile(path.join(ROOT, '.env')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const DB_PATH = process.env.RECREATE_DB || path.join(ROOT, 'data', 'recreate.sqlite');
let db = null;
let pgPool = null;
let databaseReady = false;
async function initializeDatabase({ useNetlifyDatabase = process.env.NETLIFY === 'true' || Boolean(process.env.NETLIFY_DB_URL) } = {}) {
  if (databaseReady) return;
  if (useNetlifyDatabase) {
    const [{ getConnectionString }, { Pool }] = await Promise.all([
      import('@netlify/database'),
      import('pg'),
    ]);
    pgPool = new Pool({ connectionString: getConnectionString(), max: 4 });
    await pgPool.query('SELECT 1');
  } else {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    db = new DatabaseSync(DB_PATH);
    db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE, salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS prompts (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, prompt TEXT NOT NULL, subject TEXT NOT NULL, style TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS prompts_user_created ON prompts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);`);
    db.exec('PRAGMA foreign_keys=ON');
  }
  databaseReady = true;
}
function pgSql(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}
async function dbGet(sql, ...params) {
  if (pgPool) return (await pgPool.query(pgSql(sql), params)).rows[0];
  return db.prepare(sql).get(...params);
}
async function dbAll(sql, ...params) {
  if (pgPool) return (await pgPool.query(pgSql(sql), params)).rows;
  return db.prepare(sql).all(...params);
}
async function dbRun(sql, ...params) {
  if (pgPool) {
    const result = await pgPool.query(pgSql(sql), params);
    return { changes: result.rowCount, lastInsertRowid: result.rows[0]?.id };
  }
  return db.prepare(sql).run(...params);
}
async function dbInsert(sql, ...params) {
  if (pgPool) return (await pgPool.query(pgSql(sql), params)).rows[0];
  return db.prepare(sql).get(...params);
}

const json = (res, status, data, extra = {}) => { res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff', ...extra }); res.end(JSON.stringify(data)); };
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(v => v.trim().split(/=(.*)/s).slice(0,2)).filter(x=>x.length===2));
function parseBody(req) { return new Promise((resolve,reject)=>{let data='';req.on('data', chunk=>{data+=chunk;if(data.length>12*1024*1024){reject(new Error('Request too large'));req.destroy();}});req.on('end',()=>{try{resolve(JSON.parse(data||'{}'));}catch{reject(new Error('Invalid request'));}});req.on('error',reject);}); }
async function setSession(res, userId, remember=false) {
  const token=crypto.randomBytes(32).toString('base64url'), expiry=Date.now()+(remember?30:1)*86400000;
  await dbRun('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)',hashToken(token),userId,expiry);
  const secure=process.env.NODE_ENV==='production'||process.env.NETLIFY==='true'||process.env.RECREATE_SECURE_COOKIES==='true'?'; Secure':'';
  res.setHeader('Set-Cookie',`recreate_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${remember?2592000:86400}${secure}`);
}
function clearSession(res) { const secure=process.env.NODE_ENV==='production'||process.env.NETLIFY==='true'||process.env.RECREATE_SECURE_COOKIES==='true'?'; Secure':'';res.setHeader('Set-Cookie',`recreate_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`); }
async function currentUser(req) {
  const token=cookies(req).recreate_session;if(!token)return null;
  const row=await dbGet('SELECT u.id,u.name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?',hashToken(token),Date.now());
  return row||null;
}
function safeUser(user){return {id:user.id,name:user.name,email:user.email};}
const geminiApiKey=process.env.GEMINI_API_KEY?.trim();
const geminiModel=process.env.GEMINI_VISION_MODEL?.trim()||'gemini-3.8-flash';
const gemini=geminiApiKey?new GoogleGenAI({apiKey:geminiApiKey,apiVersion:'v1beta',httpOptions:{timeout:60000}}):null;
function logAnalysisFailure(error){
  const causes=[error,error?.cause,...(Array.isArray(error?.cause?.errors)?error.cause.errors:[])].filter(Boolean);
  const codes=[...new Set(causes.map(item=>item.code).filter(code=>typeof code==='string'))];
  const statuses=[...new Set(causes.map(item=>item.status||item.statusCode).filter(status=>Number.isInteger(status)))];
  const message=String(error?.message||'').replace(/AIza[\w-]+/g,'[redacted]').replace(/((?:api[_-]?)?key\s*[=:]\s*)[^\s,&"}]+/ig,'$1[redacted]').replace(/data:[^,\s]+;base64,[A-Za-z0-9+/=]+/g,'data:[redacted]').replace(/[A-Za-z0-9+/]{160,}={0,2}/g,'[redacted]').slice(0,300);
  console.error('Media analysis request failed',JSON.stringify({name:typeof error?.name==='string'?error.name:'Error',codes,statuses,message}));
}
async function analyzeWithGemini(frames,mediaKind){
  const instruction=`Analyze this ${mediaKind==='video'?'short video represented by ordered frames':'image'} and write one detailed, natural-language prompt that could recreate its visible scene in an image-generation tool. Describe only visible evidence. Include subject and appearance, pose and positioning, clothing and accessories, setting, camera angle and composition, lighting and shadows, color palette, mood, visual aesthetic, and photography or image-making details. For video, combine the ordered frames into one coherent description of the scene and motion; do not describe each frame separately. Do not identify real people or invent unseen details. Return only the final prompt text; do not generate an image.`;
  const models=[...new Set([geminiModel,'gemini-3-flash-preview'])];
  for(let index=0;index<models.length;index++){
    try{
      const response=await gemini.models.generateContent({
        model:models[index],
        contents:[{role:'user',parts:[{text:instruction},...frames.map(frame=>({inlineData:{mimeType:frame.mimeType,data:frame.data}}))]}],
        config:{maxOutputTokens:900},
      });
      const text=String(response.text||'').trim();
      if(!text)throw new Error('Analysis service returned no prompt text');
      if(index>0)console.warn('Media analysis used the alternate model after a temporary service issue.');
      return text;
    }catch(error){
      const status=error?.status||error?.statusCode;
      const canFailOver=index===0&&models.length>1&&[429,500,502,503,504].includes(status);
      if(!canFailOver)throw error;
      logAnalysisFailure(error);
    }
  }
  throw new Error('Media analysis did not return a prompt.');
}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname.startsWith('/api/')){
    try{
      if(req.method==='GET'&&url.pathname==='/api/me') {const user=await currentUser(req);return json(res,200,{user:user?safeUser(user):null});}
      if(req.method==='GET'&&url.pathname==='/api/status') return json(res,200,{analysisReady:Boolean(gemini)});
      if(req.method==='POST'&&url.pathname==='/api/signup'){
        const b=await parseBody(req),name=String(b.name||'').trim(),email=String(b.email||'').trim().toLowerCase(),password=String(b.password||'');
        if(name.length<2||name.length>80)return json(res,400,{error:'Enter a name between 2 and 80 characters.'});
        if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return json(res,400,{error:'Enter a valid email address.'});
        if(password.length<10||password.length>128)return json(res,400,{error:'Use a password between 10 and 128 characters.'});
        const salt=crypto.randomBytes(16).toString('hex'),digest=crypto.scryptSync(password,salt,64).toString('hex');
        let result;try{result=await dbInsert('INSERT INTO users(name,email,salt,password_hash) VALUES(?,?,?,?) RETURNING id',name,email,salt,digest);}catch(e){if(e.code==='23505'||String(e.message).includes('UNIQUE'))return json(res,409,{error:'An account with that email already exists. Try logging in.'});throw e;}
        const user={id:Number(result.id),name,email};await setSession(res,user.id);return json(res,201,{user});
      }
      if(req.method==='POST'&&url.pathname==='/api/login'){
        const b=await parseBody(req),email=String(b.email||'').trim().toLowerCase(),password=String(b.password||'');
        const row=await dbGet('SELECT id,name,email,salt,password_hash FROM users WHERE email=?',email);
        const candidate=row?crypto.scryptSync(password,row.salt,64):crypto.scryptSync(password,'recreate-dummy-salt',64);
        if(!row||!crypto.timingSafeEqual(candidate,Buffer.from(row.password_hash,'hex')))return json(res,401,{error:'Email or password is incorrect.'});
        await dbRun('DELETE FROM sessions WHERE user_id=? AND expires_at<=?',row.id,Date.now());await setSession(res,row.id,Boolean(b.remember));return json(res,200,{user:safeUser(row)});
      }
      if(req.method==='POST'&&url.pathname==='/api/logout'){
        const token=cookies(req).recreate_session;if(token)await dbRun('DELETE FROM sessions WHERE token_hash=?',hashToken(token));clearSession(res);return json(res,200,{ok:true});
      }
      const user=await currentUser(req);if(!user)return json(res,401,{error:'Please log in to continue.'});
      if(req.method==='GET'&&url.pathname==='/api/prompts'){
        const prompts=await dbAll('SELECT id,prompt,subject,style,created_at AS "createdAt" FROM prompts WHERE user_id=? ORDER BY id DESC LIMIT 30',user.id);return json(res,200,{prompts});
      }
      if(req.method==='POST'&&url.pathname==='/api/analyze'){
        if(!gemini)return json(res,503,{error:'We could not analyze your media. Please try again.'});
        const b=await parseBody(req),mediaKind=b.mediaKind==='video'?'video':'image',frames=b.frames;
        if(!Array.isArray(frames)||frames.length<1||frames.length>8)return json(res,400,{error:'Upload an image or choose a video so the app can prepare analysis frames.'});
        const parsedFrames=frames.map(frame=>{
          if(typeof frame!=='string')return null;
          const match=frame.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/);
          return match?{mimeType:match[1],data:match[2]}:null;
        });
        if(parsedFrames.some(frame=>!frame)||frames.reduce((n,frame)=>n+(typeof frame==='string'?frame.length:0),0)>10*1024*1024)return json(res,400,{error:'The selected media could not be prepared. Try a smaller image or video.'});
        try{
          const prompt=await analyzeWithGemini(parsedFrames,mediaKind),subject=mediaKind==='video'?'Video analysis':'Image analysis';
          const saved=await dbInsert('INSERT INTO prompts(user_id,prompt,subject,style) VALUES(?,?,?,?) RETURNING id',user.id,prompt,subject,'Image-to-prompt');
          return json(res,201,{prompt:{id:Number(saved.id),prompt,subject,style:'Image-to-prompt',createdAt:new Date().toISOString()}});
        }catch(error){logAnalysisFailure(error);return json(res,error.name==='TimeoutError'||error?.status===504?504:502,{error:'We could not analyze your media. Please try again.'});}
      }
      const promptEdit=url.pathname.match(/^\/api\/prompts\/(\d+)$/);
      if(req.method==='PATCH'&&promptEdit){
        const b=await parseBody(req),prompt=String(b.prompt||'').trim();if(!prompt||prompt.length>12000)return json(res,400,{error:'Prompt text must be between 1 and 12,000 characters.'});
        const result=await dbRun('UPDATE prompts SET prompt=? WHERE id=? AND user_id=?',prompt,Number(promptEdit[1]),user.id);if(!result.changes)return json(res,404,{error:'Saved prompt not found.'});
        return json(res,200,{prompt:{id:Number(promptEdit[1]),prompt}});
      }
      if(req.method==='POST'&&url.pathname==='/api/prompts'){
        return json(res,410,{error:'Prompt generation now analyzes an uploaded image or video. Use /api/analyze.'});
      }
      if(req.method==='PATCH'&&url.pathname==='/api/profile'){
        const b=await parseBody(req),name=String(b.name||'').trim();if(name.length<2||name.length>80)return json(res,400,{error:'Name must be between 2 and 80 characters.'});
        await dbRun('UPDATE users SET name=? WHERE id=?',name,user.id);return json(res,200,{user:{...safeUser(user),name}});
      }
      return json(res,404,{error:'Not found.'});
    }catch(e){console.error(e);return json(res,e.message==='Request too large'?413:400,{error:e.message==='Request too large'?'Request is too large.':'Something went wrong. Please try again.'});}
  }
  const relative=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname.slice(1)),file=path.resolve(ROOT,'public',relative);
  if(!file.startsWith(path.resolve(ROOT,'public')+path.sep)){res.writeHead(403);return res.end('Forbidden');}
  fs.readFile(file,(err,content)=>{if(err){res.writeHead(404);return res.end('Not found');}const ext=path.extname(file);const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.svg':'image/svg+xml'};res.writeHead(200,{'Content-Type':types[ext]||'application/octet-stream','Cache-Control':ext==='.js'||ext==='.html'?'no-store':'no-cache','X-Content-Type-Options':'nosniff'});res.end(content);});
});
if(require.main===module){
  initializeDatabase().then(()=>server.listen(PORT,HOST,()=>console.log(`ReCreate AI is running at http://${HOST}:${PORT}`))).catch(error=>{console.error('Database initialization failed',error.message);process.exitCode=1;});
}
module.exports={server,initializeDatabase};
