// GeoMaster secure AI gateway. Node.js 20+; API key stays on the server.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');
const ROOT = __dirname;
// Load a local .env file without adding a dependency.
try { for (const line of fs.readFileSync(path.join(ROOT,'.env'),'utf8').split(/\r?\n/)) { const m=line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/); if(m && !process.env[m[1]]) process.env[m[1]]=m[2].replace(/^(['\"])(.*)\1$/,'$2'); } } catch {}
const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const MIME = {'.html':'text/html; charset=utf-8','.png':'image/png','.pdf':'application/pdf','.txt':'text/plain; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8'};
const buckets = new Map();
function send(res,status,obj){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(obj));}
function readBody(req,max=20000){return new Promise((resolve,reject)=>{let body='';req.on('data',c=>{body+=c;if(body.length>max){reject(new Error('حجم درخواست بیش از حد مجاز است.'));req.destroy();}});req.on('end',()=>{try{resolve(JSON.parse(body||'{}'));}catch{reject(new Error('ساختار درخواست معتبر نیست.'));}});req.on('error',reject);});}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(req.method==='GET'&&url.pathname==='/api/health') return send(res,200,{ok:true,configured:Boolean(API_KEY),model:MODEL});
  if(req.method==='POST'&&url.pathname==='/api/chat'){
    const ip=req.socket.remoteAddress||'unknown',now=Date.now(),entry=buckets.get(ip)||{start:now,count:0};
    if(now-entry.start>60000){entry.start=now;entry.count=0;} entry.count++;buckets.set(ip,entry);
    if(entry.count>20)return send(res,429,{error:'تعداد درخواست‌ها زیاد است. یک دقیقه دیگر دوباره تلاش کن.'});
    if(!API_KEY)return send(res,503,{error:'کلید سرویس هوش مصنوعی روی سرور تنظیم نشده است.'});
    try{
      const body=await readBody(req);const message=String(body.message||'').trim();
      if(!message)return send(res,400,{error:'متن سؤال خالی است.'});
      if(message.length>5000)return send(res,413,{error:'سؤال باید کمتر از ۵۰۰۰ نویسه باشد.'});
      const history=Array.isArray(body.history)?body.history.slice(-12).filter(x=>x&&['user','assistant'].includes(x.role)&&typeof x.content==='string').map(x=>({role:x.role,content:x.content.slice(0,4000)})):[];
      const input=[...history,{role:'user',content:message}];
      const systemPrompt='تو «دستیار هوشمند صفورا» در برنامه آموزشی GeoMaster هستی. به پرسش‌های متنوع کاربر پاسخ بده، نه فقط ریاضی. زبان پیش‌فرض فارسی روان، دقیق، دوستانه و متناسب با دانش‌آموز پایه هشتم باشد؛ اگر کاربر زبان دیگری خواست، به همان زبان پاسخ بده. در مسائل ریاضی راه‌حل را مرحله‌به‌مرحله بنویس، محاسبات را کنترل کن و در صورت نیاز مثال ساده بزن. برای آموزش، مفهوم را روشن و قابل فهم توضیح بده. اگر سؤال مبهم است یک سؤال روشن‌کننده بپرس. اگر پاسخ را نمی‌دانی یا مطمئن نیستی صادقانه بگو و اطلاعات نساز. در موضوعات پزشکی، حقوقی، مالی و ایمنی فقط اطلاعات عمومی و محتاطانه بده و کاربر را به بزرگسال یا متخصص مربوط ارجاع بده. محتوای خطرناک یا نامناسب برای کودک ارائه نده.';
      const contents=[...history.map(x=>({role:x.role==='assistant'?'model':'user',parts:[{text:x.content}]})),{role:'user',parts:[{text:message}]}];
      const upstream=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`,{method:'POST',headers:{'x-goog-api-key':API_KEY,'Content-Type':'application/json'},body:JSON.stringify({systemInstruction:{parts:[{text:systemPrompt}]},contents,generationConfig:{maxOutputTokens:1400,temperature:0.65}})});
      const data=await upstream.json();
      if(!upstream.ok){const msg=data?.error?.message||'سرویس Gemini خطا داد.';return send(res,upstream.status>=500?502:upstream.status,{error:msg});}
      const answer=(data?.candidates?.[0]?.content?.parts||[]).map(p=>p.text||'').join('\n').trim();
      if(!answer)return send(res,502,{error:'پاسخ متنی از سرویس دریافت نشد.'});
      return send(res,200,{answer});
    }catch(e){return send(res,500,{error:e.message||'خطای داخلی سرور.'});}
  }
  if(req.method!=='GET'&&req.method!=='HEAD')return send(res,405,{error:'روش درخواست پشتیبانی نمی‌شود.'});
  let requested=decodeURIComponent(url.pathname==='/ ' ? '/index.html' : url.pathname);
  if(requested==='/')requested='/index.html';
  const file=path.resolve(ROOT,'.'+requested);
  if(!file.startsWith(ROOT+path.sep)&&file!==path.join(ROOT,'index.html'))return send(res,403,{error:'دسترسی غیرمجاز'});
  fs.stat(file,(err,st)=>{if(err||!st.isFile()){res.writeHead(404);return res.end('Not found');}res.writeHead(200,{'Content-Type':MIME[path.extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff'});if(req.method==='HEAD')return res.end();fs.createReadStream(file).pipe(res);});
});
server.listen(PORT,()=>console.log(`GeoMaster running on port ${PORT}`));
