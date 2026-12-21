import express from 'express';import cookieParser from 'cookie-parser';import jwt from 'jsonwebtoken';import bcrypt from 'bcryptjs';
import multer from 'multer';import rateLimit from 'express-rate-limit';import AdmZip from 'adm-zip';import pdf from 'pdf-parse/lib/pdf-parse.js';
import fs from 'fs/promises';import path from 'path';import crypto from 'crypto';import {q} from './db.js';
const STORE=path.resolve('storage'),SECRET=process.env.JWT_SECRET;
if(!SECRET||SECRET.startsWith('replace'))throw new Error('Set JWT_SECRET in .env');
const app=express();app.use(express.json(),cookieParser());
const fail=(s,m)=>{throw Object.assign(new Error(m),{status:s})};
const need=ok=>ok||fail(403,'You do not have access to this.');
const audit=(req,a,d='')=>q('INSERT INTO audit(user_id,action,detail,ip) VALUES(?,?,?,?)',[req.user?.id??null,a,String(d).slice(0,400),req.ip]);

// Folder tree and permissions: 0 none, 1 view/download, 2 upload/update. Grants flow to subfolders.
async function tree(){
  const f=new Map((await q('SELECT f.*,d.name dept FROM folders f JOIN departments d ON d.id=f.dept_id')).map(x=>[x.id,x]));
  const g=await q('SELECT * FROM grants');
  const name=id=>{const p=[];for(let i=id;i;i=f.get(i).parent_id)p.unshift(f.get(i).name);return f.get(id).dept+' / '+p.join(' / ')};
  const level=(id,u)=>{
    const x=f.get(id);if(!x)return 0;
    if(u.role==='manager'&&x.dept_id===u.dept_id)return 2;
    let l=['admin','management'].includes(u.role)?1:0;
    for(let i=id;i;i=f.get(i).parent_id)for(const r of g.filter(r=>r.folder_id===i)){
      if(r.type==='all')l=Math.max(l,1);
      else if(r.ref_id===(r.type==='user'?u.id:u.dept_id))l=Math.max(l,r.level);
    }
    return l;
  };
  const own=(id,u)=>u.role==='manager'&&f.get(id)?.dept_id===u.dept_id;
  return {f,g,name,level,own};
}

app.post('/api/login',rateLimit({windowMs:900000,limit:10,skipSuccessfulRequests:true,message:{error:'Too many attempts. Try again later.'}}),async(req,res)=>{
  const [u]=await q('SELECT * FROM users WHERE email=? AND active=1',[String(req.body.email)]);
  if(!u||!await bcrypt.compare(String(req.body.password),u.password)){await audit(req,'login_failed',req.body.email);fail(401,'Sign-in failed. Check your details or contact the admin.');}
  req.user=u;await audit(req,'login');
  res.cookie('token',jwt.sign({id:u.id},SECRET,{expiresIn:'8h'}),{httpOnly:true,sameSite:'strict',secure:process.env.COOKIE_SECURE==='true'}).json({});
});
app.use('/api',async(req,res,next)=>{
  let id;try{id=jwt.verify(req.cookies.token,SECRET).id}catch{fail(401,'')}
  [req.user]=await q('SELECT id,name,role,dept_id FROM users WHERE id=? AND active=1',[id]);
  if(!req.user)fail(401,'');next();
});
app.post('/api/logout',async(req,res)=>{await audit(req,'logout');res.clearCookie('token').json({})});

app.get('/api/data',async(req,res)=>{
  const u=req.user,t=await tree(),boss=['admin','management'].includes(u.role),pm=u.role==='manager';
  const folders=[...t.f.keys()].filter(i=>t.level(i,u)).map(i=>({id:i,path:t.name(i),parent:t.f.get(i).parent_id,level:t.level(i,u),own:t.own(i,u)})).sort((a,b)=>a.path.localeCompare(b.path));
  const depts=await q('SELECT * FROM departments ORDER BY name');
  const users=u.role==='admin'?await q('SELECT id,emp_no,name,email,mobile,dept_id,location,role,active FROM users ORDER BY name')
    :pm?await q('SELECT id,emp_no,name FROM users WHERE active=1 ORDER BY name'):[];
  let stats=[],active=0;
  if(boss||pm){
    stats=await q('SELECT d.id,d.name,COUNT(DISTINCT f.id) files,COALESCE(SUM(v.size),0) size FROM departments d LEFT JOIN folders o ON o.dept_id=d.id LEFT JOIN files f ON f.folder_id=o.id LEFT JOIN versions v ON v.file_id=f.id GROUP BY d.id,d.name ORDER BY size DESC');
    if(pm)stats=stats.filter(s=>s.id===u.dept_id);
    active=(await q('SELECT COUNT(*) n FROM users WHERE active=1'))[0].n;
  }
  res.json({me:u,folders,depts,users,stats,active});
});

app.get('/api/folders/:id',async(req,res)=>{
  const id=+req.params.id,t=await tree();need(t.level(id,req.user));
  const files=await q('SELECT f.id,f.name,v.id vid,v.size,v.created,u.name who,(SELECT COUNT(*) FROM versions WHERE file_id=f.id) version FROM files f JOIN versions v ON v.id=(SELECT MAX(id) FROM versions WHERE file_id=f.id) JOIN users u ON u.id=v.user_id WHERE f.folder_id=? ORDER BY f.name',[id]);
  res.json({files,grants:t.own(id,req.user)?t.g.filter(g=>g.folder_id===id):[]});
});
app.post('/api/folders',async(req,res)=>{
  const u=req.user,parent=+req.body.parent||null,name=String(req.body.name||'').trim(),t=await tree();
  need(u.role==='manager'&&u.dept_id&&(!parent||t.own(parent,u))&&name);
  await q('INSERT INTO folders(dept_id,parent_id,name) VALUES(?,?,?)',[u.dept_id,parent,name]);await audit(req,'folder_create',name);res.json({});
});
app.post('/api/folders/:id/grants',async(req,res)=>{
  const id=+req.params.id,t=await tree();need(t.own(id,req.user));
  const [type,ref]=String(req.body.who).split(':'),level=type!=='all'&&+req.body.level===2?2:1;
  await q('INSERT INTO grants(folder_id,type,ref_id,level) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE level=VALUES(level)',[id,type,+ref,level]);
  await audit(req,'grant',`${t.name(id)} to ${req.body.who} level ${level}`);res.json({});
});
app.delete('/api/folders/:id/grants/:gid',async(req,res)=>{
  const id=+req.params.id,t=await tree();need(t.own(id,req.user));
  await q('DELETE FROM grants WHERE id=? AND folder_id=?',[+req.params.gid,id]);await audit(req,'revoke',t.name(id));res.json({});
});

async function textOf(buf,ext){
  try{
    if(ext==='.pdf')return (await pdf(buf)).text;
    if(!['.docx','.xlsx','.pptx'].includes(ext))return '';
    return new AdmZip(buf).getEntries().filter(e=>/^(word\/document|xl\/sharedStrings|ppt\/slides\/slide\d+)\.xml$/.test(e.entryName))
      .map(e=>e.getData().toString().replace(/<\//g,' </').replace(/<[^>]+>/g,'')).join(' ');
  }catch{return ''}
}
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:25*1048576}}).single('doc');
const gate=async(req,res,next)=>{req.tree=await tree();need(req.tree.level(+req.params.id,req.user)===2);next()};
app.post('/api/folders/:id/upload',gate,upload,async(req,res)=>{
  if(!req.file)fail(400,'Choose a file.');
  const fid=+req.params.id;let name=Buffer.from(req.file.originalname,'latin1').toString('utf8').slice(-200);
  const ext=path.extname(name).toLowerCase();
  if(!/^\.(docx?|xlsx?|pptx?|pdf)$/.test(ext))fail(400,'Only Word, Excel, PowerPoint and PDF files are allowed.');
  let [file]=req.body.file?await q('SELECT id,name FROM files WHERE id=? AND folder_id=?',[+req.body.file,fid]):await q('SELECT id,name FROM files WHERE folder_id=? AND name=?',[fid,name]);
  if(file&&path.extname(file.name).toLowerCase()!==ext)fail(400,'The new version must be the same file type.');
  const stored=crypto.randomBytes(20).toString('hex')+ext,text=(await textOf(req.file.buffer,ext)).slice(0,1000000),action=file?'update':'upload';
  await fs.writeFile(path.join(STORE,stored),req.file.buffer);
  if(file){name=file.name;await q('UPDATE files SET content=? WHERE id=?',[text,file.id]);}
  else file={id:(await q('INSERT INTO files(folder_id,name,content) VALUES(?,?,?)',[fid,name,text])).insertId};
  await q('INSERT INTO versions(file_id,stored,size,user_id) VALUES(?,?,?,?)',[file.id,stored,req.file.size,req.user.id]);
  await audit(req,action,`${req.tree.name(fid)} / ${name}`);res.json({});
});
app.get('/api/download/:vid',async(req,res)=>{
  const [v]=await q('SELECT v.stored,f.name,f.folder_id FROM versions v JOIN files f ON f.id=v.file_id WHERE v.id=?',[+req.params.vid]);
  const t=await tree();need(v&&t.level(v.folder_id,req.user));
  await audit(req,'download',`${t.name(v.folder_id)} / ${v.name}`);res.download(path.join(STORE,v.stored),v.name);
});
app.get('/api/search',async(req,res)=>{
  const t=await tree(),ids=[...t.f.keys()].filter(i=>t.level(i,req.user));
  const s='%'+String(req.query.s||'').replace(/[\\%_]/g,'\\$&')+'%';
  const rows=ids.length?await q('SELECT f.name,f.folder_id,(SELECT MAX(id) FROM versions WHERE file_id=f.id) vid FROM files f WHERE f.folder_id IN (?) AND (f.name LIKE ? OR f.content LIKE ?) LIMIT 100',[ids,s,s]):[];
  res.json(rows.map(r=>({...r,folder:t.name(r.folder_id)})));
});
app.get('/api/access',async(req,res)=>{
  const me=req.user,pm=me.role==='manager';need(me.role!=='member');
  const t=await tree(),users=await q('SELECT u.*,d.name dept FROM users u LEFT JOIN departments d ON d.id=u.dept_id WHERE active=1 ORDER BY u.name');
  res.json(users.map(u=>({name:u.name,dept:u.dept,role:u.role,folders:[...t.f.values()].filter(f=>(!pm||f.dept_id===me.dept_id)&&t.level(f.id,u)).map(f=>t.name(f.id)+(t.level(f.id,u)===2?' (update)':' (view)'))})).filter(u=>u.folders.length));
});
app.get('/api/audit',async(req,res)=>{need(req.user.role==='admin');
  res.json(await q('SELECT a.id,a.created,u.name,a.action,a.detail,a.ip FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 100 OFFSET ?',[Math.max(0,parseInt(req.query.n)||0)*100]));});
app.post('/api/depts',async(req,res)=>{const n=String(req.body.name||'').trim();need(req.user.role==='admin'&&n);
  await q('INSERT INTO departments(name) VALUES(?)',[n]);await audit(req,'dept_create',n);res.json({});});
app.post('/api/users',async(req,res)=>{need(req.user.role==='admin');
  const b=req.body,id=+b.id||0,pw=b.password||'';
  if((pw||!id)&&pw.length<8)fail(400,'Password needs at least 8 characters.');
  const d=[b.emp_no,b.name,b.email,b.mobile,+b.dept_id||null,b.location,b.role,id===req.user.id?1:+b.active];
  const hash=pw&&await bcrypt.hash(pw,10);
  if(id){await q('UPDATE users SET emp_no=?,name=?,email=?,mobile=?,dept_id=?,location=?,role=?,active=? WHERE id=?',[...d,id]);if(hash)await q('UPDATE users SET password=? WHERE id=?',[hash,id]);}
  else await q('INSERT INTO users(emp_no,name,email,mobile,dept_id,location,role,active,password) VALUES(?)',[[...d,hash]]);
  await audit(req,'user_save',`${b.email} role ${b.role} active ${d[7]}`);res.json({});});

app.use(express.static('../client/dist'));
app.use((e,req,res,next)=>{const dup=e.code==='ER_DUP_ENTRY';if(!e.status&&!dup)console.error(e);
  res.status(e.status||(dup?409:500)).json({error:dup?'That name, email or employee number already exists.':e.status?e.message:e.code==='LIMIT_FILE_SIZE'?'Maximum file size is 25 MB.':'Something went wrong.'});});
await fs.mkdir(STORE,{recursive:true});
app.listen(process.env.PORT||4000,()=>console.log('Running'));
