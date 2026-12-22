import {useState,useEffect,useCallback} from 'react';import {createRoot} from 'react-dom/client';import './style.css';
async function api(url,body,method){
  const form=body instanceof FormData;
  const r=await fetch('/api/'+url,{method:method||(body?'POST':'GET'),headers:body&&!form?{'Content-Type':'application/json'}:{},body:form?body:body&&JSON.stringify(body)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok)throw Object.assign(new Error(d.error||'Request failed'),{status:r.status});
  return d;
}
const size=b=>b>=1073741824?(b/1073741824).toFixed(2)+' GB':b>=1048576?(b/1048576).toFixed(1)+' MB':Math.ceil(b/1024)+' KB';
const P={Dashboard:'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',Folders:'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',Access:'M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z',Users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',Audit:'M9 5h10M9 12h10M9 19h10M4 5h.01M4 12h.01M4 19h.01',Out:'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9'};
const Icon=({n})=><svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={P[n]}/></svg>;
const Table=({head,rows})=><div className="scroll"><table><thead><tr>{head.map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>
  {rows.map((r,i)=><tr key={i}>{r.map((c,j)=><td key={j}>{c}</td>)}</tr>)}{!rows.length&&<tr><td colSpan={head.length} style={{textAlign:'center',color:'#6b7689',padding:32}}>Nothing here yet.</td></tr>}</tbody></table></div>;
const Download=({id})=><a href={'/api/download/'+id}>Download</a>;
function Form({onSend,children,className='row',label}){
  const [busy,setBusy]=useState(false);
  return <form className={className} onSubmit={async e=>{e.preventDefault();const el=e.target;setBusy(true);if(await onSend(new FormData(el)))el.reset();setBusy(false);}}>{children}<button disabled={busy}>{label}</button></form>;
}
function useLoad(url,dep){
  const [d,set]=useState(null);
  useEffect(()=>{let on=true;set(null);if(url)api(url).then(x=>on&&set(x)).catch(e=>on&&set({error:e.message}));return()=>{on=false}},[url,dep]);
  return d;
}
function Folder({data,id,open,run,tick}){
  const cur=data.folders.find(f=>f.id===id),d=useLoad(id&&'folders/'+id,tick);
  const ids=new Set(data.folders.map(f=>f.id));
  const kids=data.folders.filter(f=>id?f.parent===id:!ids.has(f.parent));
  const pm=data.me.role==='manager'&&data.me.dept_id;
  const who=[['all:0','All employees (view only)'],...data.depts.map(x=>['dept:'+x.id,'Department: '+x.name]),...data.users.map(x=>['user:'+x.id,`${x.name} (${x.emp_no})`])];
  const up=(file,label)=><Form label={label} onSend={fd=>{if(file)fd.append('file',file);return run(`folders/${id}/upload`,fd)}}><input type="file" name="doc" accept=".doc,.docx,.xls,.xlsx,.ppt,.pptx,.pdf" required/></Form>;
  return <><h2 style={{marginTop:0}}>{cur?cur.path:'Folders'}</h2>
    <ul className="list">{kids.map(f=><li key={f.id}><button className="link" onClick={()=>open(f.id)}>{f.path}</button></li>)}</ul>
    {pm&&(!id||cur?.own)&&<Form key={'n'+id} label="Create" onSend={fd=>run('folders',{name:fd.get('name'),parent:id})}><input name="name" placeholder={id?'New subfolder name':'New folder name'} required/></Form>}
    {d?.error&&<p className="msg">{d.error}</p>}
    {d?.files&&<div key={id}>
      <Table head={['File','Version','Size','Updated','Action']} rows={d.files.map(f=>[f.name,f.version,size(f.size),`${f.created} by ${f.who}`,<><Download id={f.vid}/>{cur.level===2&&up(f.id,'Update')}</>])}/>
      {cur.level===2&&<><h2>Upload a file</h2>{up(null,'Upload')}</>}
      {cur.own&&<><h2>Who can open this folder</h2>
        <Form label="Give access" onSend={fd=>run(`folders/${id}/grants`,Object.fromEntries(fd))}>
          <select name="who">{who.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>
          <select name="level"><option value="1">View and download</option><option value="2">Upload and update</option></select></Form>
        <Table head={['Given to','Access','']} rows={d.grants.map(g=>[who.find(w=>w[0]===g.type+':'+g.ref_id)?.[1]||'Inactive user',g.level===2?'Update':'View',<button onClick={()=>run(`folders/${id}/grants/${g.id}`,null,'DELETE')}>Remove access</button>])}/></>}
    </div>}</>;
}
function Users({data,run}){
  const [e,setE]=useState({});
  const fields={emp_no:'Employee number',name:'Name',email:'Email',mobile:'Mobile',location:'Location'};
  return <><h2 style={{marginTop:0}}>Add department</h2><Form label="Add" onSend={fd=>run('depts',Object.fromEntries(fd))}><input name="name" placeholder="Department name" required/></Form>
    <h2>{e.id?'Edit user':'Add user'}</h2>
    <Form key={e.id||0} className="grid box" label="Save user" onSend={async fd=>{const ok=await run('users',{...Object.fromEntries(fd),id:e.id});if(ok)setE({});return ok}}>
      {Object.entries(fields).map(([k,l])=><input key={k} name={k} placeholder={l} defaultValue={e[k]||''} required/>)}
      <select name="dept_id" defaultValue={e.dept_id||''}><option value="">No department</option>{data.depts.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select>
      <select name="role" defaultValue={e.role||'member'}><option value="member">Team member</option><option value="manager">Manager (PM)</option><option value="management">Management</option><option value="admin">Admin</option></select>
      <select name="active" defaultValue={e.active??1}><option value="1">Active</option><option value="0">Inactive</option></select>
      <input type="password" name="password" placeholder={e.id?'New password (optional)':'Password'}/></Form>
    <h2>All users</h2>
    <Table head={['Emp no','Name','Email','Mobile','Department','Location','Role','Status','']} rows={data.users.map(u=>[u.emp_no,u.name,u.email,u.mobile,data.depts.find(d=>d.id===u.dept_id)?.name,u.location,<span className="badge role">{u.role}</span>,<span className={'badge '+(u.active?'ok':'off')}>{u.active?'Active':'Inactive'}</span>,<button onClick={()=>{setE(u);scrollTo(0,0)}}>Edit</button>])}/></>;
}
function App(){
  const [data,setData]=useState(),[page,setPage]=useState('Dashboard'),[fid,setFid]=useState(null),[msg,setMsg]=useState(''),[tick,setTick]=useState(0),[s,setS]=useState(''),[n,setN]=useState(0);
  const load=useCallback(()=>api('data').then(setData).catch(e=>{setData(null);if(e.status!==401)setMsg(e.message)}),[]);
  useEffect(()=>{load()},[load]);
  const run=async(url,body,method)=>{try{await api(url,body,method);setMsg('Saved.');await load();setTick(t=>t+1);return true}catch(e){setMsg(e.message);if(e.status===401)setData(null);return false}};
  const extra=useLoad(data&&page==='Access'?'access':null,tick);
  if(data===undefined)return <main>Loading…</main>;
  if(!data)return <main className="login">
    <section className="login-brand"><div className="logo">P</div><h1>Parity Documents</h1><p>Secure, organised document management for your whole team. Sign in to access your folders.</p></section>
    <section className="login-panel"><h2>Welcome back</h2><p className="muted">Sign in to your account</p>{msg&&<p className="msg">{msg}</p>}
      <Form className="box" label="Sign in" onSend={async fd=>{try{await api('login',Object.fromEntries(fd));setMsg('');setPage('Dashboard');setFid(null);await load()}catch(e){setMsg(e.message)}}}><input type="email" name="email" placeholder="Email" required/><input type="password" name="password" placeholder="Password" required/></Form>
    </section></main>;
  const {me,stats}=data,admin=me.role==='admin',oversee=me.role!=='member';
  const open=id=>{setFid(id);setPage('Folders');setMsg('')};
  const rows=Array.isArray(extra)?extra:[],max=Math.max(1,...stats.map(x=>+x.size));
  const tabs=['Dashboard','Folders',oversee&&'Access',admin&&'Users',admin&&'Audit'].filter(Boolean);
  return <div className="shell">
    <aside><div className="brand"><div className="logo">P</div>Parity Documents</div>
      <nav>{tabs.map(t=><button key={t} className={page===t?'on':''} onClick={()=>{setPage(t);setFid(null);setMsg('')}}><Icon n={t}/>{t}</button>)}</nav>
      <div className="who"><div className="avatar">{me.name?.[0]?.toUpperCase()}</div><div><b>{me.name}</b><small>{me.role}</small></div></div>
      <nav className="signout"><button onClick={async()=>{await api('logout',{});setData(null)}}><Icon n="Out"/>Sign out</button></nav>
    </aside>
    <div className="content">
      <header className="topbar"><h1>{page}</h1>
        <Form label="Search" onSend={fd=>{setS(fd.get('s'));setPage('Search')}}><input name="s" placeholder="Search file names and contents" required/></Form>
      </header>
      <main>{msg&&<p className="msg">{msg}</p>}
      {extra?.error&&<p className="msg">{extra.error}</p>}
      {page==='Dashboard'&&(oversee?<>
        <div className="stats">{[['Departments',stats.length],['Files',stats.reduce((a,x)=>a+ +x.files,0)],['Space used',size(stats.reduce((a,x)=>a+ +x.size,0))],['Active users',data.active]].map(([k,v])=><div key={k}><strong>{v}</strong>{k}</div>)}</div>
        <h2>Storage by department</h2>{stats.map(x=><div className="bar" key={x.id}><span>{x.name}: {x.files} files, {size(x.size)}</span><i style={{width:x.size/max*100+'%'}}/></div>)}</>
        :<><h2 style={{marginTop:0}}>Your folders</h2><Table head={['Folder','Access']} rows={data.folders.map(f=>[<button className="link" onClick={()=>open(f.id)}>{f.path}</button>,<span className="badge role">{f.level===2?'View and update':'View only'}</span>])}/></>)}
      {page==='Folders'&&<Folder data={data} id={fid} open={open} run={run} tick={tick}/>}
      {page==='Search'&&<><h2 style={{marginTop:0}}>Search results</h2><SearchResults s={s} open={open}/></>}
      {page==='Access'&&<><h2 style={{marginTop:0}}>Folder access by user</h2><Table head={['User','Department','Role','Folders']} rows={rows.map(u=>[u.name,u.dept,<span className="badge role">{u.role}</span>,u.folders?.map(f=><div key={f}>{f}</div>)])}/></>}
      {page==='Users'&&<Users data={data} run={run}/>}
      {page==='Audit'&&<><h2 style={{marginTop:0}}>Audit trail</h2><AuditTable n={n}/><div className="row"><button disabled={!n} onClick={()=>setN(n-1)}>Newer</button><button onClick={()=>setN(n+1)}>Older</button></div></>}
      </main>
    </div></div>;
}
function SearchResults({s,open}){const d=useLoad('search?s='+encodeURIComponent(s));
  return <Table head={['File','Folder','']} rows={(Array.isArray(d)?d:[]).map(r=>[r.name,<button className="link" onClick={()=>open(r.folder_id)}>{r.folder}</button>,<Download id={r.vid}/>])}/>;}
function AuditTable({n}){const d=useLoad('audit?n='+n);
  return <Table head={['When','User','Action','Detail','IP']} rows={(Array.isArray(d)?d:[]).map(r=>[r.created,r.name,r.action,r.detail,r.ip])}/>;}
createRoot(document.getElementById('root')).render(<App/>);