const MODELS = [
  {id:"zero",name:"Han zero 1.7",initial:"H",provider:"OpenRouter",description:"High-Accuracy Neural-engine. A general-purpose assistant for research, writing, learning, planning, coding, creativity, robotics, and more.",placeholder:"Message Han...",suggestions:["Help me research and compare two ideas","Explain a difficult topic in simple terms","Help me plan a project from start to finish","Review this code and find potential bugs"]}
];
const STORAGE_KEY="rangersAiHistory";
const loadHistory=()=>{try{const value=JSON.parse(localStorage.getItem(STORAGE_KEY)||"[]");return Array.isArray(value)?value:[]}catch{return[]}};
const state={model:"zero",messages:[],busy:false,history:loadHistory(),activeChatId:null};
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function active(){return MODELS.find(m=>m.id===state.model)||MODELS[0]}
function showStatus(message){$("status").textContent=message;$("status").hidden=!message}
const AI_ENDPOINT="https://hnhbavlgqbkxbvqdrlgh.supabase.co/functions/v1/han-ai";
async function refreshCredits(){
  const client=window.rangersSupabase;
  let session=null;
  if(client){const {data,error}=await client.auth.getSession();if(error){$("creditMeter").textContent="Usage unavailable";return}session=data?.session||null}
  try{
    const headers={"apikey":"sb_publishable_Lb2iv7AJ1bABxADToJ9g4Q_S6CczSYN"};
    if(session?.access_token)headers.Authorization="Bearer "+session.access_token;
    const response=await fetch(AI_ENDPOINT,{method:"GET",headers});
    const usage=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(usage.error||"Usage unavailable");
    $("creditMeter").textContent=usage.guest?("Guest · "+usage.remaining+"/30 credits · shared "+usage.sharedRemaining+"/500"):usage.unlimited?"Unlimited":usage.remaining+" / "+usage.limit+" messages";
    if(!usage.guest){$("hanUpgrade").textContent=usage.plan==="free"?"Upgrade plan":"Plan: "+usage.plan.toUpperCase();$("hanUpgrade").title=usage.lifetime?"Beta plan · free for life":"View Han plans";}
  }catch{$("creditMeter").textContent="Usage unavailable"}
}
async function syncAiAccount(){
  const client=window.rangersSupabase;
  const button=$("aiLogin");
  if(!client){button.textContent="Loading account…";return}
  const {data}=await client.auth.getSession();
  const user=data?.session?.user;
  if(user){
    button.textContent=user.user_metadata?.display_name||user.email||"Account";
    button.title="Signed in to Han";
    button.classList.remove("primary");
    $("hanUpgrade").hidden=false;$("hanSupport").hidden=false;
    const profile=await client.from("profiles").select("role,han_plan,han_plan_lifetime").eq("id",user.id).maybeSingle();
    $("hanAdminLink").hidden=!["owner","co_owner","admin"].includes(profile.data?.role);
    const tester=await client.rpc("han_is_approved_tester");
    $("hanTesterLink").hidden=!(tester.data===true);
    $("accountArea").querySelector(".signout")?.remove();
    const out=document.createElement("button");out.type="button";out.className="account-chip signout";out.textContent="Sign out";
    out.addEventListener("click",async()=>{await client.auth.signOut();});
    $("accountArea").append(out);
  }else{
    button.textContent="Log in";button.title="Sign in to Han or use your existing Rangers credentials";button.classList.add("primary");
    $("hanUpgrade").hidden=false;$("hanUpgrade").textContent="Explore plans";$("hanSupport").hidden=true;$("hanAdminLink").hidden=true;$("hanTesterLink").hidden=true;
    $("accountArea").querySelector(".signout")?.remove();
  }
  await refreshCredits();
}
$("aiLogin").addEventListener("click",()=>{window.location.href="./login.html";});
window.addEventListener("rangers-auth-state",syncAiAccount);
window.addEventListener("load",()=>setTimeout(syncAiAccount,0));


// Han plan applications and private support conversation.
const closeHanModals=()=>document.querySelectorAll(".han-modal").forEach(m=>m.classList.remove("open"));
document.querySelectorAll("[data-close-han]").forEach(b=>b.addEventListener("click",closeHanModals));
document.querySelectorAll(".han-modal").forEach(m=>m.addEventListener("click",e=>{if(e.target===m)m.classList.remove("open")}));
$("hanAccountSettings").addEventListener("click",()=>{window.location.href="./settings.html"});
$("hanSettingsUpgrade").addEventListener("click",()=>{
  $("hanSettingsModal").classList.remove("open");
  if(!window.rangersSupabase){showStatus("Account services are still loading. Refresh and try again.");return}
  $("hanUpgrade").click();
});
$("hanUpgrade").addEventListener("click",async()=>{
  const client=window.rangersSupabase;const {data}=await client?.auth.getSession();
  if(!data?.session){showStatus("Sign in to apply for a Han plan.");return}
  $("hanPlanStatus").textContent="";
  $("hanApplicationStatus").innerHTML="Loading your application status…";
  const applications=await client.from("han_plan_applications").select("id,requested_plan,status,submitted_at,reviewed_at").eq("user_id",data.session.user.id).order("submitted_at",{ascending:false}).limit(1);
  if(applications.error)throw applications.error;
  const latest=applications.data?.[0];
  if(latest?.status==="approved"){
    $("hanApplicationStatus").innerHTML='<strong>Approved · '+esc(latest.requested_plan.toUpperCase())+' free for life</strong><br>Your beta application was accepted. Your Tester Hub access is checked automatically.';
    $("hanPlanForm").hidden=true;
  }else if(latest?.status==="pending"){
    $("hanApplicationStatus").innerHTML='<strong>Application under review · '+esc(latest.requested_plan.toUpperCase())+'</strong><br>Your application was received. We will update this status when it has been reviewed.';
    $("hanPlanForm").hidden=true;
  }else{
    $("hanApplicationStatus").innerHTML=latest?.status==="rejected"?'<strong>Application not accepted</strong><br>You can submit a new application with updated details.':'<strong>No application submitted yet</strong><br>Apply for Pro or Max. Approved beta testers receive their plan free for life.';
    $("hanPlanForm").hidden=false;
  }
  $("hanUpgradeModal").classList.add("open");
});
$("hanPlanForm").addEventListener("submit",async e=>{
  e.preventDefault();const button=e.currentTarget.querySelector("button");button.disabled=true;
  try{
    const client=window.rangersSupabase;const {data}=await client.auth.getSession();
    if(!data?.session)throw new Error("Please sign in again.");
    const result=await client.rpc("han_submit_plan_application",{p_plan:$("hanPlanChoice").value,p_reason:$("hanPlanReason").value.trim()});
    if(result.error)throw result.error;
    $("hanPlanStatus").textContent="Application submitted. Approved beta testers receive Pro or Max free for life.";
    $("hanApplicationStatus").innerHTML='<strong>Pending review</strong><br>Your application has been submitted. Check back here for the decision.';
    $("hanPlanForm").reset();$("hanPlanForm").hidden=true;
  }catch(err){$("hanPlanStatus").textContent=err.message||"Could not submit application."}
  finally{button.disabled=false}
});
async function loadHanSupport(){
  const client=window.rangersSupabase;const {data}=await client.auth.getSession();if(!data?.session)return;
  const result=await client.from("han_support_messages").select("id,body,is_staff,created_at").eq("user_id",data.session.user.id).order("created_at",{ascending:true}).limit(100);
  if(result.error){$("hanSupportStatus").textContent="Support inbox unavailable. Run the Han plans and support migration.";return}
  $("hanSupportLog").innerHTML=(result.data||[]).map(m=>'<div class="han-support-message '+(m.is_staff?"":"mine")+'">'+esc(m.body)+'<small>'+(m.is_staff?"Han team":"You")+' · '+new Date(m.created_at).toLocaleString()+'</small></div>').join("")||'<p class="han-modal-copy">No messages yet. Send a bug report or question to start the conversation.</p>';
  $("hanSupportLog").scrollTop=$("hanSupportLog").scrollHeight;
}
$("hanSupport").addEventListener("click",async()=>{$("hanSupportStatus").textContent="";$("hanSupportModal").classList.add("open");await loadHanSupport()});
$("hanSupportForm").addEventListener("submit",async e=>{
  e.preventDefault();const button=e.currentTarget.querySelector("button");button.disabled=true;
  try{
    const client=window.rangersSupabase;const {data}=await client.auth.getSession();if(!data?.session)throw new Error("Please sign in again.");
    const body=$("hanSupportText").value.trim();const result=await client.from("han_support_messages").insert({user_id:data.session.user.id,sender_id:data.session.user.id,body,is_staff:false});
    if(result.error)throw result.error;
    $("hanSupportText").value="";$("hanSupportStatus").textContent="Sent to the Han team.";await loadHanSupport();
  }catch(err){$("hanSupportStatus").textContent=err.message||"Could not send message."}
  finally{button.disabled=false}
});

function closeModelMenu(){$("modelMenu").hidden=true;$("modelSelect").setAttribute("aria-expanded","false")}
function renderModelSelect(){const selected=active();$("modelSelectName").textContent=selected.name;$("modelSelect").setAttribute("aria-label","Selected model: "+selected.name+". Choose Han model.");$("modelMenu").innerHTML='<div class="model-menu-label">Choose a model</div>'+MODELS.map(m=>'<button type="button" class="model-option" role="option" data-model="'+esc(m.id)+'" aria-selected="'+(m.id===state.model)+'"><span>'+esc(m.name)+'</span><span class="model-option-check">'+(m.id===state.model?'✓':'')+'</span></button>').join("");$("modelMenu").querySelectorAll("[data-model]").forEach(button=>button.addEventListener("click",()=>{closeModelMenu();switchModel(button.dataset.model)}))}
$("modelSelect").addEventListener("click",()=>{const opening=$("modelMenu").hidden;$("modelMenu").hidden=!opening;$("modelSelect").setAttribute("aria-expanded",String(opening))});
document.addEventListener("click",event=>{if(!$("modelPicker").contains(event.target))closeModelMenu()});
document.addEventListener("keydown",event=>{if(event.key==="Escape")closeModelMenu()});
function switchModel(id){state.model=MODELS.some(m=>m.id===id)?id:"zero";const m=active();$("prompt").placeholder=m.placeholder;renderModelSelect();renderWelcome();renderMessages();if(state.activeChatId)persistCurrent()}
function renderWelcome(){
  const m=active();
  $("welcome").innerHTML='<div class="welcome-mark"><img src="./assets/han-emblem.svg" alt="" aria-hidden="true"></div><h1>Meet Han zero 1.7</h1><p>'+esc(m.description)+'</p><div class="suggestions" id="suggestions">'+m.suggestions.map(s=>'<button class="suggestion" type="button">'+esc(s)+'</button>').join("")+'</div><section class="han-upgrade-promo" aria-label="Han free beta upgrade"><div class="han-upgrade-promo-copy"><span class="han-upgrade-kicker">BETA TESTER APPLICATIONS · LIMITED ACCESS</span><strong>Get Han Pro or Max free for life.</strong><p>Apply to become a beta tester. If accepted, your Pro (50 messages/day) or Max (150 messages/day) plan is yours for life — no payment, no subscription, and no expiration. You will also unlock the private Tester Hub.</p></div><button id="welcomeUpgrade" type="button">Apply free for life →</button></section>';
  $("welcome").hidden=state.messages.length>0;
  $("welcome").querySelectorAll(".suggestion").forEach(b=>b.addEventListener("click",()=>{$("prompt").value=b.textContent;$("prompt").focus()}));
  $("welcomeUpgrade").addEventListener("click",()=>$("hanUpgrade").click());
}
function formatText(text){
  const source=String(text??"");
  if(window.marked?.parse&&window.DOMPurify?.sanitize){
    const rendered=window.marked.parse(source,{gfm:true,breaks:true});
    return window.DOMPurify.sanitize(rendered,{USE_PROFILES:{html:true}});
  }
  return '<p>'+esc(source).replace(/\n/g,"<br>")+'</p>';
}
function renderMessages(){
  const box=$("messages");
  box.innerHTML=state.messages.map(m=>'<article class="message '+m.role+'"><div class="bubble-avatar">'+(m.role==="user"?"Y":active().initial)+'</div><div class="bubble">'+formatText(m.content)+'</div></article>').join("");
  box.querySelectorAll(".message.assistant").forEach((article)=>{const index=Array.from(box.querySelectorAll(".message")).indexOf(article);const message=state.messages[index];if(!message)return;const actions=document.createElement("div");actions.className="han-message-actions";const add=(label,kind)=>{const button=document.createElement("button");button.type="button";button.textContent=label;button.addEventListener("click",()=>parent.postMessage({type:"han-save-open-document",kind,title:"Han AI response",content:message.content},location.origin));actions.append(button)};add("Save to Han Write","write");add("Save to Han Files","file");const match=message.content.match(/```(javascript|js|html|css|python|py|java|cpp|go)?\s*\n([\s\S]*?)```/i);if(match){const button=document.createElement("button");button.type="button";button.textContent="Open code in Han Code";button.addEventListener("click",()=>parent.postMessage({type:"han-open-code-snippet",language:match[1]||"javascript",code:match[2]},location.origin));actions.append(button)}article.append(actions)});
  $("welcome").hidden=state.messages.length>0;
  $("chatScroll").scrollTop=$("chatScroll").scrollHeight;
}
function makeTitle(messages){return (messages.find(m=>m.role==="user")?.content||"New chat").replace(/\s+/g," ").slice(0,58)}
function persistCurrent(){
  if(!state.messages.length)return;
  const item={id:state.activeChatId||("chat-"+Date.now()+"-"+Math.random().toString(36).slice(2,7)),title:makeTitle(state.messages),model:"zero",messages:state.messages.slice(),updatedAt:Date.now()};
  state.activeChatId=item.id;
  const index=state.history.findIndex(h=>h.id===item.id);
  if(index>=0)state.history[index]=item;else state.history.unshift(item);
  state.history.sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
  state.history=state.history.slice(0,40);
  try{localStorage.setItem(STORAGE_KEY,JSON.stringify(state.history))}catch{showStatus("This browser could not save more chat history. You can still continue this conversation.")}
  renderHistory();
}
function renderHistory(){
  const list=$("historyList");
  if(!state.history.length){list.innerHTML='<div class="empty-history">Your conversations will appear here.</div>';return}
  list.innerHTML=state.history.map(h=>'<div class="history-item"><button type="button" class="history-open '+(h.id===state.activeChatId?'active':'')+'" data-chat="'+esc(h.id)+'" title="'+esc(h.title)+'">'+esc(h.title||"New chat")+'</button><button type="button" class="history-delete" data-delete-chat="'+esc(h.id)+'" aria-label="Delete chat: '+esc(h.title||"New chat")+'" title="Delete chat">×</button></div>').join("");
  list.querySelectorAll("[data-chat]").forEach(b=>b.addEventListener("click",()=>openChat(b.dataset.chat)));
  list.querySelectorAll("[data-delete-chat]").forEach(b=>b.addEventListener("click",()=>deleteChat(b.dataset.deleteChat)));
}
let pendingDeleteChatId=null;
function deleteChat(id){const chat=state.history.find(item=>item.id===id);if(!chat)return;pendingDeleteChatId=id;$("deleteChatDescription").textContent='Delete "'+(chat.title||"New chat")+'" from your chat history? This cannot be undone.';$("deleteChatModal").classList.add("open");$("cancelDeleteChat").focus()}
function confirmDeleteChat(){if(!pendingDeleteChatId)return;const id=pendingDeleteChatId;pendingDeleteChatId=null;$("deleteChatModal").classList.remove("open");state.history=state.history.filter(item=>item.id!==id);try{localStorage.setItem(STORAGE_KEY,JSON.stringify(state.history))}catch{}if(state.activeChatId===id){state.activeChatId=null;state.messages=[];state.busy=false;showStatus("");renderWelcome();renderMessages()}renderHistory()}
$("cancelDeleteChat").addEventListener("click",()=>{$("deleteChatModal").classList.remove("open");pendingDeleteChatId=null});
$("confirmDeleteChat").addEventListener("click",confirmDeleteChat);
$("deleteChatModal").addEventListener("click",event=>{if(event.target===$("deleteChatModal")){$("deleteChatModal").classList.remove("open");pendingDeleteChatId=null}});
function openChat(id){
  const h=state.history.find(item=>item.id===id);if(!h)return;
  state.activeChatId=h.id;state.model="zero";state.messages=Array.isArray(h.messages)?h.messages.slice():[];
  $("prompt").placeholder=active().placeholder;renderModelSelect();renderWelcome();renderMessages();renderHistory();showStatus("");$("sidebar").classList.remove("open");
}
function newChat(){
  if(state.messages.length)persistCurrent();
  state.messages=[];state.activeChatId=null;showStatus("");renderWelcome();renderMessages();renderHistory();$("prompt").value="";$("prompt").placeholder=active().placeholder;$("prompt").focus();$("sidebar").classList.remove("open");
}
async function sendMessage(text){
  const clean=text.trim();if(!clean||state.busy)return;
  state.messages.push({role:"user",content:clean});$("prompt").value="";persistCurrent();renderMessages();state.busy=true;$("send").disabled=true;showStatus("");
  const typing=document.createElement("div");typing.className="typing";typing.textContent=active().name+" is thinking…";$("messages").append(typing);$("chatScroll").scrollTop=$("chatScroll").scrollHeight;
  try{
    const client=window.rangersSupabase;
    let session=null;
    if(client){const {data,error}=await client.auth.getSession();if(error)throw error;session=data?.session||null}
    const headers={"Content-Type":"application/json","apikey":"sb_publishable_Lb2iv7AJ1bABxADToJ9g4Q_S6CczSYN"};
    if(session?.access_token)headers.Authorization="Bearer "+session.access_token;
    const response=await fetch(AI_ENDPOINT,{method:"POST",headers,body:JSON.stringify({model:state.model,messages:state.messages.slice(-16)})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||"Han request failed ("+response.status+").");
    await refreshCredits();
    state.messages.push({role:"assistant",content:result.reply||"Han returned an empty response."});
    typing.remove();persistCurrent();renderMessages();
  }catch(error){typing.remove();showStatus(error.message||"Could not contact Han.");persistCurrent();renderMessages()}
  finally{state.busy=false;$("send").disabled=false;$("prompt").focus();await refreshCredits()}
}
$("composer").addEventListener("submit",e=>{e.preventDefault();sendMessage($("prompt").value)});
$("prompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("composer").requestSubmit()}});
$("prompt").addEventListener("input",()=>{$("prompt").style.height="auto";$("prompt").style.height=Math.min($("prompt").scrollHeight,170)+"px"});
$("modelSelect").addEventListener("change",e=>switchModel(e.target.value));
$("newChat").addEventListener("click",newChat);
window.addEventListener("storage",event=>{if(event.key==="hanAiCreditsUpdated")refreshCredits()});
$("openSidebar").addEventListener("click",()=>$("sidebar").classList.add("open"));
$("closeSidebar").addEventListener("click",()=>$("sidebar").classList.remove("open"));
renderModelSelect();renderWelcome();renderMessages();renderHistory();$("prompt").placeholder=active().placeholder;

