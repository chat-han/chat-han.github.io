import {createClient} from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
const URL="https://hnhbavlgqbkxbvqdrlgh.supabase.co",KEY="sb_publishable_Lb2iv7AJ1bABxADToJ9g4Q_S6CczSYN";
const db=createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id), esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let user=null,role="",accounts=[],tab="accounts",messages=[],usageSummary=null,usageDays=[],storeApps=[];
function note(s,error=false){$("notice").textContent=s;$("notice").className="notice"+(error?" danger":"")}
const withTimeout=(promise,ms,label)=>Promise.race([promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error(label+" timed out. Please refresh and try again.")),ms))]);
async function boot(){
 $("auth").textContent="Checking your account…";
 try {
 const {data,error}=await withTimeout(db.auth.getSession(),8000,"Account session check");if(error)throw error;user=data.session?.user;
 if(!user){$("auth").innerHTML='<h2>Sign in required</h2><p class="muted">Log in with your Han admin account first.</p><a href="./login.html" class="btn">Sign in to Han</a>';return}
 const p=await withTimeout(db.from("profiles").select("role,display_name").eq("id",user.id).maybeSingle(),8000,"Admin permission check");if(p.error)throw p.error;role=p.data?.role||"";
 if(!["owner","co_owner","admin"].includes(role)){$("auth").innerHTML='<h2>Access denied</h2><p class="muted">This dashboard is only available to Han administrators.</p><a href="./index.html" class="btn">Back to Han</a>';return}
 $("auth").hidden=true;$("dashboard").hidden=false;await load();
 } catch(error) {
 $("auth").innerHTML='<h2>Could not verify your account</h2><p class="muted">'+esc(error.message||"Please try again.")+'</p><button class="btn" id="retryAdminCheck" type="button">Retry verification</button>';
 $("retryAdminCheck").addEventListener("click",()=>boot());
 }
}
async function load(){
 const [a,apps,msg,us,ud,store]=await Promise.all([db.rpc("han_admin_accounts"),db.from("han_plan_applications").select("*").order("submitted_at",{ascending:false}).limit(100),db.from("han_support_messages").select("*").order("created_at",{ascending:true}).limit(1000),db.rpc("han_admin_usage_summary"),db.rpc("han_admin_usage_daily",{p_days:30}),db.from("han_store_apps").select("id,title,description,version,status,review_note,created_at,owner_id,reviewed_at").order("created_at",{ascending:false}).limit(200)]);
 if(a.error){note("Could not load accounts. Run the Han plans and support SQL migration. "+a.error.message,true);return}
 accounts=a.data||[];messages=msg.data||[];storeApps=store.data||[];usageSummary=us.data?.[0]||null;usageDays=ud.data||[];if(us.error||ud.error)note("Usage charts need the Han guest credits and analytics SQL migration.",true);
 $("stats").innerHTML='<article class="stat"><small>ACCOUNTS</small><strong>'+accounts.length+'</strong></article><article class="stat"><small>PRO</small><strong>'+accounts.filter(x=>x.han_plan==="pro").length+'</strong></article><article class="stat"><small>MAX</small><strong>'+accounts.filter(x=>x.han_plan==="max").length+'</strong></article><article class="stat"><small>PENDING APPLICATIONS</small><strong>'+((apps.data||[]).filter(x=>x.status==="pending").length)+'</strong></article>';
 window.hanApps=apps.data||[];render();
}
function renderUsagePanel(panel){
 const s=usageSummary||{};
 panel.innerHTML='<h2>Usage analytics</h2><p class="muted">Daily totals are based on successful recorded message requests. Guest limits reset at 00:00 UTC.</p><section class="stats usage-kpis"><article class="stat"><small>ACCOUNT MESSAGES TODAY</small><strong>'+Number(s.account_messages_today||0).toLocaleString()+'</strong></article><article class="stat"><small>GUEST CREDITS TODAY</small><strong>'+Number(s.guest_messages_today||0).toLocaleString()+' / 500</strong></article><article class="stat"><small>GUEST IPs TODAY</small><strong>'+Number(s.guest_unique_ips_today||0).toLocaleString()+'</strong></article><article class="stat"><small>ALL-TIME MESSAGES</small><strong>'+Number((s.account_lifetime_messages||0)+(s.guest_lifetime_messages||0)).toLocaleString()+'</strong></article></section><div class="usage-legend"><span><i class="account-key"></i> Accounts</span><span><i class="guest-key"></i> Guests</span></div><div class="admin-usage-chart">'+usageDays.map(d=>{const a=Number(d.account_messages||0),g=Number(d.guest_messages||0),max=Math.max(1,...usageDays.map(x=>Number(x.account_messages||0)+Number(x.guest_messages||0)));return '<div class="admin-usage-col" title="'+d.day+': '+a+' account, '+g+' guest"><div class="admin-usage-stack"><i class="admin-account-bar" style="height:'+(a/max*100)+'%"></i><i class="admin-guest-bar" style="height:'+(g/max*100)+'%"></i></div><small>'+String(d.day).slice(8)+'</small></div>'}).join('')+'</div><p class="muted">Account lifetime messages: '+Number(s.account_lifetime_messages||0).toLocaleString()+' · Guest lifetime credits: '+Number(s.guest_lifetime_messages||0).toLocaleString()+' · Guest cap: '+Number(s.guest_pool_limit||500)+' shared / '+Number(s.guest_ip_limit||30)+' per IP daily.</p>';
}

function render(){
 document.querySelectorAll("[data-tab]").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));
 const p=$("panel");
 if(tab==="accounts"){
 p.innerHTML='<h2>All accounts</h2><p class="muted">Change plans directly. Approved beta plans remain free for life. Staff roles always have unlimited usage.</p><div class="toolbar"><input class="input" id="search" placeholder="Search name or email..."></div><div id="accountList"></div>';
 const draw=()=>{const q=$("search").value.toLowerCase();$("accountList").innerHTML=accounts.filter(a=>(a.email+" "+a.display_name).toLowerCase().includes(q)).map(a=>'<article class="account"><div><strong>'+esc(a.display_name||"Account")+'</strong><small>'+esc(a.email)+' · '+esc(a.role)+'</small><div class="pill">'+(a.han_plan_lifetime?"Beta · free for life":a.han_plan==="free"?"Standard free":"Assigned plan")+' · '+(a.plan_limit<0?"Unlimited":a.used_24h+" / "+a.plan_limit+" used in 24h")+'</div></div><select class="input" data-plan="'+a.id+'">'+["free","pro","max","unlimited"].map(x=>'<option value="'+x+'" '+(a.han_plan===x?"selected":"")+' '+(x==="unlimited"&&!["owner","co_owner"].includes(role)?"disabled":"")+'>'+x.toUpperCase()+'</option>').join("")+'</select><button class="btn" data-save="'+a.id+'">Save plan</button></article>').join("")||'<p class="muted">No matching accounts.</p>';};
 draw();$("search").addEventListener("input",draw);
 p.querySelectorAll("[data-save]").forEach(b=>b.addEventListener("click",async()=>{const plan=p.querySelector('[data-plan="'+b.dataset.save+'"]').value;b.disabled=true;const r=await db.rpc("han_set_user_plan",{p_user_id:b.dataset.save,p_plan:plan});b.disabled=false;if(r.error)note(r.error.message,true);else{note("Plan updated.");await load();}}));
 
 }else if(tab==="store"){
 const pending=storeApps.filter(x=>x.status==="pending");
 p.innerHTML='<h2>Han Store submissions</h2><p class="muted">Review community apps before publication. Source previews are sandboxed and network access is disabled.</p>'+
 (pending.map(x=>'<article class="application"><strong>'+esc(x.title)+'</strong><small class="muted"> · v'+esc(x.version)+' · '+new Date(x.created_at).toLocaleString()+'</small><p>'+esc(x.description)+'</p><div class="toolbar"><button class="btn" data-preview-store="'+x.id+'">Review source</button><button class="btn" data-store-decision="approved" data-id="'+x.id+'">Approve</button><button class="btn danger" data-store-decision="rejected" data-id="'+x.id+'">Reject</button></div><textarea class="input" data-note="'+x.id+'" maxlength="500" placeholder="Optional review note" style="width:100%;min-height:55px"></textarea><pre class="message hidden" id="storeSource-'+x.id+'" style="max-height:260px;overflow:auto">'+''+'</pre></article>').join("")||'<p class="muted">No pending submissions.</p>')+
 '<h3>Recently reviewed</h3>'+storeApps.filter(x=>x.status!=="pending").slice(0,30).map(x=>'<div class="application"><strong>'+esc(x.title)+'</strong><small class="muted"> · '+esc(x.status)+'</small>'+(x.review_note?'<p>'+esc(x.review_note)+'</p>':'')+'</div>').join("");
 p.querySelectorAll("[data-preview-store]").forEach(b=>b.addEventListener("click",async()=>{const id=b.dataset.previewStore,source=$("storeSource-"+id);if(source.dataset.loaded==="1"){source.classList.toggle("hidden");return}b.disabled=true;b.textContent="Loading source…";const result=await db.from("han_store_apps").select("source_code").eq("id",id).single();b.disabled=false;b.textContent="Review source";if(result.error){note("Could not load app source: "+result.error.message,true);return}source.textContent=result.data.source_code||"(No source submitted)";source.dataset.loaded="1";source.classList.remove("hidden")}));
 p.querySelectorAll("[data-store-decision]").forEach(b=>b.addEventListener("click",async()=>{const id=b.dataset.id,noteText=p.querySelector('[data-note="'+id+'"]').value.trim();b.disabled=true;const r=await db.from("han_store_apps").update({status:b.dataset.storeDecision,reviewed_by:user.id,reviewed_at:new Date().toISOString(),review_note:noteText}).eq("id",id);b.disabled=false;if(r.error)note(r.error.message,true);else{note("Store app "+b.dataset.storeDecision+".");await load()}}));
 }else if(tab==="usage"){

 renderUsagePanel(p);
 }else if(tab==="applications"){
 p.innerHTML='<h2>Plan applications</h2><p class="muted">Approving a beta application grants the selected plan free for life.</p>'+((window.hanApps||[]).map(a=>{const acct=accounts.find(x=>x.id===a.user_id);return '<article class="application"><strong>'+esc(acct?.display_name||acct?.email||"Account")+' · '+esc(a.requested_plan.toUpperCase())+'</strong><small class="muted"> '+esc(acct?.email||"")+' · '+new Date(a.submitted_at).toLocaleString()+' · '+esc(a.status)+'</small><p>'+esc(a.reason)+'</p>'+(a.status==="pending"?'<button class="btn" data-review="approve" data-id="'+a.id+'">Approve · free for life</button> <button class="btn danger" data-review="reject" data-id="'+a.id+'">Reject</button>':'<small class="muted">Reviewed '+(a.reviewed_at?new Date(a.reviewed_at).toLocaleString():"")+'</small>')+'</article>'}).join("")||'<p class="muted">No applications yet.</p>');
 p.querySelectorAll("[data-review]").forEach(b=>b.addEventListener("click",async()=>{b.disabled=true;const r=await db.rpc("han_review_plan_application",{p_application_id:b.dataset.id,p_decision:b.dataset.review});if(r.error)note(r.error.message,true);else{note("Application "+b.dataset.review+"ed.");await load();}}));
 }else{
 const grouped={};for(const m of messages)(grouped[m.user_id]??=[]).push(m);
 p.innerHTML='<h2>Support inbox</h2><p class="muted">Bug reports, feedback, and account questions sent through Han.</p>'+Object.entries(grouped).map(([uid,items])=>{const acct=accounts.find(a=>a.id===uid);return '<article class="thread"><strong>'+esc(acct?.display_name||acct?.email||"User")+'</strong><small class="muted"> · '+esc(acct?.email||uid)+'</small>'+items.map(m=>'<div class="message '+(m.is_staff?"staff":"")+'"><strong>'+(m.is_staff?"Han team":"User")+'</strong><br>'+esc(m.body)+'<small class="muted"> · '+new Date(m.created_at).toLocaleString()+'</small></div>').join("")+'<form class="reply" data-reply="'+uid+'"><input class="input" maxlength="4000" required placeholder="Reply to this user..."><button class="btn">Send reply</button></form></article>'}).join("")||'<p class="muted">No support messages yet.</p>';
 p.querySelectorAll("[data-reply]").forEach(form=>form.addEventListener("submit",async e=>{e.preventDefault();const input=form.querySelector("input"),button=form.querySelector("button");button.disabled=true;const r=await db.from("han_support_messages").insert({user_id:form.dataset.reply,sender_id:user.id,body:input.value.trim(),is_staff:true});button.disabled=false;if(r.error)note(r.error.message,true);else{note("Reply sent.");await load();}}));
 }
}
document.querySelectorAll("[data-tab]").forEach(b=>b.addEventListener("click",()=>{tab=b.dataset.tab;render()}));
boot().catch(e=>note(e.message||"Could not open Han Admin.",true));
