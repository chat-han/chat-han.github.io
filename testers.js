import {createClient} from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
const URL="https://hnhbavlgqbkxbvqdrlgh.supabase.co";
const KEY="sb_publishable_Lb2iv7AJ1bABxADToJ9g4Q_S6CczSYN";
const db=createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const rooms={
  lounge:{label:"Tester Lounge",title:"Tester Lounge",description:"General discussion, questions, ideas, and updates with the Han beta tester community."},
  bugs:{label:"Bug Reports",title:"Bug Reports & Feedback",description:"Share a bug, explain how to reproduce it, and suggest improvements. Please keep one issue per message."}
};
let user=null,room="lounge",messages=[],subscription=null,busy=false;
function gate(title,body,linkText,href){
  $("chatCard").innerHTML='<div class="gate"><h2>'+esc(title)+'</h2><p>'+esc(body)+'</p>'+(href?'<a href="'+esc(href)+'">'+esc(linkText)+'</a>':'')+'</div>';
}
function formatTime(value){return new Date(value).toLocaleString([], {month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});}
function render(){
  const list=$("messages");
  if(!messages.length){list.innerHTML='<div class="empty">'+(room==="bugs"?"No reports yet. Be the first to share a bug or improvement.":"The lounge is quiet for now. Start the conversation.")+'</div>';return;}
  list.innerHTML=messages.map(m=>'<article class="message '+(m.sender_id===user.id?"mine":"")+'"><div class="message-meta"><strong>'+(m.sender_id===user.id?"You":"Tester "+esc(m.sender_id.slice(0,6)))+'</strong><span>'+esc(formatTime(m.created_at))+'</span></div><div class="message-body">'+esc(m.body)+'</div></article>').join("");
  list.scrollTop=list.scrollHeight;
}
function renderShell(){
  $("chatCard").innerHTML='<nav class="room-tabs" aria-label="Tester chat rooms"><button class="room-tab '+(room==="lounge"?"active":"")+'" data-room="lounge">Tester Lounge</button><button class="room-tab '+(room==="bugs"?"active":"")+'" data-room="bugs">Bug Reports & Feedback</button></nav><div class="room-info"><strong id="roomTitle"></strong><p id="roomDescription"></p></div><div class="messages" id="messages" aria-live="polite"></div><div class="composer-wrap"><div class="status" id="chatStatus"></div><form class="composer" id="messageForm"><textarea id="messageText" maxlength="3000" required placeholder="Write a message…"></textarea><button class="send" id="sendMessage" type="submit">Send</button></form></div>';
  $("chatCard").querySelectorAll("[data-room]").forEach(b=>b.addEventListener("click",()=>switchRoom(b.dataset.room)));
  $("messageForm").addEventListener("submit",sendMessage);
  updateRoomInfo();
}
function updateRoomInfo(){
  $("roomTitle").textContent=rooms[room].title;
  $("roomDescription").textContent=rooms[room].description;
  $("chatCard").querySelectorAll("[data-room]").forEach(b=>b.classList.toggle("active",b.dataset.room===room));
}
async function loadRoom(){
  $("chatStatus").textContent="Loading messages…";
  const {data,error}=await db.from("han_tester_messages").select("id,channel,sender_id,body,created_at").eq("channel",room).order("created_at",{ascending:false}).limit(200);
  if(error){$("chatStatus").textContent="Could not load this room: "+error.message;return;}
  messages=(data||[]).reverse();render();$("chatStatus").textContent="";
}
async function switchRoom(next){
  if(!rooms[next]||next===room)return;
  room=next;messages=[];updateRoomInfo();render();await loadRoom();
}
async function sendMessage(event){
  event.preventDefault();if(busy)return;
  const input=$("messageText"),button=$("sendMessage"),body=input.value.trim();
  if(!body)return;
  busy=true;button.disabled=true;$("chatStatus").textContent="Sending…";
  const {error}=await db.from("han_tester_messages").insert({channel:room,sender_id:user.id,body});
  if(error){$("chatStatus").textContent=error.message;busy=false;button.disabled=false;return;}
  input.value="";$("chatStatus").textContent="Sent.";
  busy=false;button.disabled=false;
}
async function boot(){
  const {data,error}=await db.auth.getSession();
  if(error)throw error;
  user=data.session?.user;
  if(!user){gate("Sign in to continue","The Tester Hub is private to accepted Han beta testers.","Sign in to Han","./login.html");return;}
  const eligible=await db.rpc("han_is_approved_tester");
  if(eligible.error){gate("Tester access is not ready","The Tester Hub database migration may not have been run yet. Please contact the Han team.");return;}
  if(eligible.data!==true){gate("Tester access only","This private hub unlocks after your Pro or Max beta application is approved and your lifetime plan is assigned.","View beta applications","./index.html");return;}
  renderShell();
  await loadRoom();
  subscription=db.channel("han-tester-hub")
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"han_tester_messages"},payload=>{
      const m=payload.new;
      if(m.channel!==room||messages.some(x=>x.id===m.id))return;
      messages.push(m);render();
    }).subscribe();
}
boot().catch(error=>gate("Could not open Tester Hub",error.message||"Please refresh and try again."));
window.addEventListener("beforeunload",()=>{if(subscription)db.removeChannel(subscription);});
