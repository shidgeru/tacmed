const express=require('express'),Database=require('better-sqlite3'),multer=require('multer'),PDF=require('pdfkit'),crypto=require('crypto'),fs=require('fs'),path=require('path');
const DATA=path.resolve(process.env.DATA_DIR||'./storage'),UP=path.join(DATA,'uploads');fs.mkdirSync(UP,{recursive:true});
const db=new Database(path.join(DATA,'app.db'));
db.exec(`create table if not exists kv(k text primary key,v text);
create table if not exists users(id integer primary key,username text unique,hash text,role text);
create table if not exists subs(id integer primary key,number text,created text,name text,data text,files text);`);
const kv=(k,d)=>{const r=db.prepare('select v from kv where k=?').get(k);return r?JSON.parse(r.v):d};
const setkv=(k,v)=>db.prepare('insert or replace into kv values(?,?)').run(k,JSON.stringify(v));
const SYS=[{id:'name',label:'ПІБ',type:'text',required:true,hint:'',system:true},{id:'age',label:'Вік',type:'number',required:true,hint:'',system:true},{id:'receipt',label:'Підтвердження оплати',type:'file',required:true,hint:'JPG, PNG, WEBP або PDF, до 10 МБ',system:true}];
const SEC=['Предмет угоди','Мета навчання','Права та обов\'язки учасника','Права та обов\'язки організатора','Правила поведінки під час навчання','Питання безпеки','Підтвердження ознайомлення з умовами','Інші положення'].map((t,i)=>({id:'s'+i,title:t,body:'Текст розділу заповнюється адміністратором.'}));
const cfg=()=>({org:'Назва організації',title:'Угода про участь у навчанні з тактичної медицини',ageMin:18,ageMax:99,fields:SYS,sections:SEC,...kv('cfg',{})});
// users
const hash=(p,s=crypto.randomBytes(16).toString('hex'))=>s+':'+crypto.scryptSync(p,s,64).toString('hex');
const check=(p,h)=>{const[s,x]=h.split(':');return crypto.timingSafeEqual(Buffer.from(x,'hex'),crypto.scryptSync(p,s,64))};
if(!db.prepare('select 1 from users').get()){const u=process.env.ADMIN_USER||'admin';let p=process.env.ADMIN_PASSWORD;if(!p){p=crypto.randomBytes(9).toString('base64url');console.log(`\nАдмін створений: ${u} / ${p}  (змініть через ADMIN_PASSWORD)\n`)}
 db.prepare('insert into users(username,hash,role) values(?,?,?)').run(u,hash(p),'admin')}
const sess=new Map(),tries=new Map();
const cookie=r=>Object.fromEntries((r.headers.cookie||'').split(';').map(c=>c.trim().split('=')).filter(c=>c[0]));
const auth=(req,res,next)=>{const s=sess.get(cookie(req).sid);if(!s||s.exp<Date.now())return res.status(401).json({error:'Потрібна авторизація'});req.user=s;next()};
const admin=(req,res,next)=>req.user.role==='admin'?next():res.status(403).json({error:'Недостатньо прав'});
const app=express();app.set('trust proxy',1);app.disable('x-powered-by');app.use(express.json({limit:'2mb'}));
app.use((q,s,n)=>{s.set({'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'});n()});
app.use(express.static(path.join(__dirname,'public')));
const ok=['image/jpeg','image/png','image/webp','application/pdf'];
const up=multer({storage:multer.diskStorage({destination:UP,filename:(q,f,cb)=>cb(null,crypto.randomBytes(20).toString('hex'))}),limits:{fileSize:10<<20,files:10},fileFilter:(q,f,cb)=>cb(null,ok.includes(f.mimetype))});
// public
app.get('/api/config',(q,s)=>{const c=cfg();s.json({...c,logo:fs.existsSync(path.join(DATA,'logo'))})});
app.get('/logo',(q,s)=>{const f=path.join(DATA,'logo');fs.existsSync(f)?s.type(fs.readFileSync(f).subarray(0,4).toString('hex')==='89504e47'?'png':'jpg').sendFile(f):s.sendStatus(404)});
app.post('/api/submit',up.any(),(req,res)=>{
 const c=cfg(),b=req.body,files=Object.fromEntries((req.files||[]).map(f=>[f.fieldname,f])),data={},saved={},err={};
 for(const f of c.fields){const v=(b[f.id]||'').toString().trim();
  if(f.type==='file'){const x=files[f.id];if(x)saved[f.id]={file:x.filename,orig:Buffer.from(x.originalname,'latin1').toString('utf8'),mime:x.mimetype};else if(f.required)err[f.id]='Завантажте файл у форматі JPG, PNG, WEBP або PDF';continue}
  if(f.type==='checkbox'){data[f.id]=v==='1'?'Так':'Ні';if(f.required&&v!=='1')err[f.id]='Підтвердіть цей пункт';continue}
  if(!v){if(f.required)err[f.id]='Це поле обов\'язкове';continue}
  if(f.type==='number'){const n=Number(v);if(isNaN(n)||(f.id==='age'&&(n<c.ageMin||n>c.ageMax)))err[f.id]=f.id==='age'?`Вік має бути від ${c.ageMin} до ${c.ageMax}`:'Введіть число'}
  if(f.type==='email'&&!/^\S+@\S+\.\S+$/.test(v))err[f.id]='Невірний email';
  if(f.type==='phone'&&!/^\+?[0-9\s()-]{7,20}$/.test(v))err[f.id]='Невірний номер телефону';
  if(f.type==='date'&&isNaN(Date.parse(v)))err[f.id]='Невірна дата';
  if(f.type==='select'&&!(f.options||[]).includes(v))err[f.id]='Оберіть варіант зі списку';
  data[f.id]=v.slice(0,2000)}
 if(b.agree!=='1')err.agree='Потрібно підтвердити ознайомлення з умовами угоди';
 if(Object.keys(err).length){(req.files||[]).forEach(f=>fs.unlink(f.path,()=>{}));return res.status(400).json({error:'Перевірте поля форми',fields:err})}
 const id=db.prepare('insert into subs(created,name,data,files) values(?,?,?,?)').run(new Date().toISOString(),data.name||'',JSON.stringify(data),JSON.stringify(saved)).lastInsertRowid;
 const number=`УГ-${new Date().getFullYear()}-${String(id).padStart(5,'0')}`;db.prepare('update subs set number=? where id=?').run(number,id);
 res.json({number,created:new Date().toISOString()})});
// admin
app.post('/api/admin/login',(req,res)=>{const ip=req.ip,t=tries.get(ip)||{n:0,u:0};if(t.n>=8&&t.u>Date.now())return res.status(429).json({error:'Забагато спроб. Зачекайте 10 хвилин'});
 const u=db.prepare('select * from users where username=?').get(String(req.body.username||''));
 if(!u||!check(String(req.body.password||''),u.hash)){tries.set(ip,{n:t.n+1,u:Date.now()+6e5});return res.status(401).json({error:'Невірний логін або пароль'})}
 tries.delete(ip);const sid=crypto.randomBytes(32).toString('hex');sess.set(sid,{user:u.username,role:u.role,exp:Date.now()+8*36e5});
 res.setHeader('Set-Cookie',`sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.NODE_ENV==='production'?'; Secure':''}`);res.json({ok:1})});
app.post('/api/admin/logout',(q,s)=>{sess.delete(cookie(q).sid);s.json({ok:1})});
const A=[auth,admin];
app.get('/api/admin/me',auth,(q,s)=>s.json({user:q.user.user}));
app.put('/api/admin/config',A,(q,s)=>{const b=q.body,c={org:String(b.org||'').slice(0,200),title:String(b.title||'').slice(0,300),ageMin:+b.ageMin||0,ageMax:+b.ageMax||120,
 sections:(b.sections||[]).map(x=>({id:String(x.id),title:String(x.title).slice(0,200),body:String(x.body).slice(0,50000)})),
 fields:(b.fields||[]).filter(f=>!SYS.some(y=>y.id===f.id)).map(f=>({id:String(f.id),label:String(f.label).slice(0,200),type:['text','number','date','phone','email','select','checkbox','file'].includes(f.type)?f.type:'text',required:!!f.required,hint:String(f.hint||'').slice(0,300),options:(f.options||[]).map(String)}))};
 const order=(b.fields||[]).map(f=>f.id),sys=SYS.map(y=>({...y,...(((b.fields||[]).find(f=>f.id===y.id))?{label:String(b.fields.find(f=>f.id===y.id).label),hint:String(b.fields.find(f=>f.id===y.id).hint||''),required:!!b.fields.find(f=>f.id===y.id).required}:{})}));
 c.fields=[...sys,...c.fields].sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));setkv('cfg',c);s.json({ok:1})});
app.post('/api/admin/logo',A,express.raw({type:['image/png','image/jpeg'],limit:'3mb'}),(q,s)=>{if(!Buffer.isBuffer(q.body)||!q.body.length)return s.status(400).json({error:'Дозволені PNG або JPG до 3 МБ'});fs.writeFileSync(path.join(DATA,'logo'),q.body);s.json({ok:1})});
app.get('/api/admin/subs',A,(q,s)=>{let r=db.prepare(`select id,number,created,name from subs where name like ? order by created ${q.query.order==='asc'?'asc':'desc'}`).all('%'+(q.query.q||'')+'%');s.json(r)});
const sub=id=>{const r=db.prepare('select * from subs where id=?').get(id);return r&&{...r,data:JSON.parse(r.data),files:JSON.parse(r.files)}};
app.get('/api/admin/subs/:id',A,(q,s)=>{const r=sub(q.params.id);r?s.json({...r,fields:cfg().fields}):s.sendStatus(404)});
app.delete('/api/admin/subs/:id',A,(q,s)=>{const r=sub(q.params.id);if(r){Object.values(r.files).forEach(f=>fs.unlink(path.join(UP,f.file),()=>{}));db.prepare('delete from subs where id=?').run(r.id)}s.json({ok:1})});
app.get('/api/admin/subs/:id/file/:fid',A,(q,s)=>{const f=(sub(q.params.id)||{files:{}}).files[q.params.fid];if(!f)return s.sendStatus(404);
 s.set({'Content-Type':f.mime,'Content-Disposition':`${q.query.dl?'attachment':'inline'}; filename*=UTF-8''${encodeURIComponent(f.orig)}`});s.sendFile(path.join(UP,f.file))});
app.get('/api/admin/subs/:id/pdf',A,(q,s)=>{const r=sub(q.params.id);if(!r)return s.sendStatus(404);const c=cfg(),d=new PDF({size:'A4',margin:56});
 d.registerFont('R',path.join(__dirname,'fonts/DejaVuSans.ttf'));d.registerFont('B',path.join(__dirname,'fonts/DejaVuSans-Bold.ttf'));
 s.set({'Content-Type':'application/pdf','Content-Disposition':`attachment; filename="${r.number}.pdf"`});d.pipe(s);
 try{const lf=path.join(DATA,'logo');if(fs.existsSync(lf))d.image(lf,56,50,{fit:[60,60]})}catch{}
 d.font('B').fontSize(11).fillColor('#7a0f1a').text(c.org,130,56,{align:'right'}).moveDown(.2).font('R').fillColor('#444').fontSize(9).text(`№ ${r.number}  ·  ${new Date(r.created).toLocaleDateString('uk-UA')}`,{align:'right'});
 d.moveDown(3).font('B').fontSize(16).fillColor('#111').text(c.title,56,undefined,{align:'center'}).moveDown(.5);
 d.moveTo(56,d.y).lineTo(539,d.y).strokeColor('#b8902a').lineWidth(1.5).stroke().moveDown();
 d.font('B').fontSize(12).fillColor('#7a0f1a').text('Дані учасника').moveDown(.4);
 for(const f of c.fields){const v=f.type==='file'?(r.files[f.id]?'Файл: '+r.files[f.id].orig:'—'):(r.data[f.id]??'—');d.font('B').fontSize(10).fillColor('#111').text(f.label+': ',{continued:true}).font('R').text(String(v)).moveDown(.2)}
 for(const x of c.sections){d.moveDown().font('B').fontSize(12).fillColor('#7a0f1a').text(x.title).moveDown(.3).font('R').fontSize(10).fillColor('#222').text(x.body,{align:'justify'})}
 d.moveDown(1.5).font('B').fontSize(10).fillColor('#111').text('Учасник підтвердив, що ознайомився(-лася) з умовами угоди.');d.end()});
app.listen(process.env.PORT||3000,()=>console.log('http://localhost:'+(process.env.PORT||3000)));
