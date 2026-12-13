import { supabaseClient } from "./supabase-client.js";
const sp=id=>document.getElementById(id);
const spEsc=(v="")=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let specialCourses=[],specialAdmin=false,specialEditing=null;

// Passcode unlock goes to the ACL Worker (production database), which checks the passcode and assigns a seat.
async function specialUnlock(args){
 let token=sessionStorage.getItem("aclLegacyToken")||localStorage.getItem("aclLegacyToken");
 if(!token){const {data}=await supabaseClient.auth.getSession();token=data?.session?.access_token||data?.session?.accessToken||""}
 if(!token)throw new Error("Please sign in to ACL first.");
 let response;
 try{response=await fetch("https://acl-neon-api.drmohamedalaa90.workers.dev/learning/special-courses",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({action:"unlock",...args})})}catch(e){throw new Error("Could not connect to ACL. Check your internet connection and try again.")}
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.message||(response.status===401?"Your sign-in has expired. Please sign in again.":"Could not unlock the course (HTTP "+response.status+")."));
 return data;
}
async function specialApi(action,args={}){if(action==="unlock")return specialUnlock(args);const {data,error}=await supabaseClient.rpc("acl_special_course_api",{p_action:action,p_args:args});if(error)throw error;return data}
function specialLaunch(course){return course.launch_path||("basic-special-course.html?edition=basic&course="+encodeURIComponent(course.id))}
function renderCourseHallShortcut(){const host=sp("basicLaunchCountdown"),course=specialCourses.find(c=>c.released&&c.has_access);if(!host||!course)return;host.classList.add("course-shortcut-active");host.innerHTML=`<a class="basic-course-hall-shortcut" href="${spEsc(specialLaunch(course))}"><span><small>YOUR SPECIAL COURSE</small><strong>Continue ${spEsc(course.title)}</strong></span><b>Open course →</b></a>`;host.setAttribute("aria-label",`Open ${course.title} course page`)}
function renderSpecialHome(){
 const host=sp("basicSpecialCourses");if(!host)return;
 const rows=specialCourses.filter(c=>c.released);
 host.innerHTML=rows.length?rows.map(c=>`<article class="special-course-card">${c.cover_image_url?`<div class="special-course-cover" style="background-image:url('${spEsc(c.cover_image_url)}'),url('assets/images/acl-share-preview-20261024.png')"></div>`:""}<div class="special-course-content"><div class="special-course-top"><div class="special-course-logo">${c.logo_url?`<img src="${spEsc(c.logo_url)}" alt="" onerror="this.onerror=null;this.src='assets/images/acl-header-mark.svg'">`:"ACL"}</div><span class="special-course-badge">SPECIAL COURSE</span></div><h3>${spEsc(c.title)}</h3><p>${spEsc(c.description||"Exclusive ACL course module")}</p><div class="special-course-footer"><span class="special-course-meta">${c.seat_number?`Your seat: <b>${String(c.seat_number).padStart(3,"0")}</b>`:(c.passcode_required?"Passcode protected":"Open access")}</span>${c.has_access?`<a class="special-course-open" href="${spEsc(specialLaunch(c))}">Open course →</a>`:`<button class="special-course-open" type="button" data-special-unlock="${spEsc(c.id)}">Enter passcode</button>`}</div></div></article>`).join(""):'<div class="special-course-empty">No special course is currently available.</div>';
 host.querySelectorAll("[data-special-unlock]").forEach(b=>b.onclick=()=>openPasscode(b.dataset.specialUnlock));
 renderCourseHallShortcut();
}
function openPasscode(id){const course=specialCourses.find(c=>c.id===id);if(!course)return;sp("specialPasscodeTitle").textContent=course.title;sp("specialPasscodeModule").value=id;sp("specialPasscodeInput").value="";sp("specialPasscodeStatus").textContent="";sp("specialPasscodeForm").hidden=false;sp("specialSeatReveal").hidden=true;document.querySelectorAll('input[name="specialGender"]').forEach(input=>input.checked=false);sp("specialPasscodeModal").hidden=false}
function closePasscode(){if(sp("specialPasscodeModal"))sp("specialPasscodeModal").hidden=true}
sp("specialPasscodeCancel")?.addEventListener("click",closePasscode);
sp("specialPasscodeModal")?.addEventListener("click",e=>{if(e.target===sp("specialPasscodeModal"))closePasscode()});
sp("specialPasscodeForm")?.addEventListener("submit",async e=>{e.preventDefault();const btn=sp("specialPasscodeSubmit"),status=sp("specialPasscodeStatus"),gender=document.querySelector('input[name="specialGender"]:checked')?.value;if(!gender){status.textContent="Choose male or female first.";return}btn.disabled=true;let wait=5;status.textContent=`Securing a unique seat… ${wait}`;try{await new Promise(resolve=>{const timer=setInterval(()=>{wait-=1;status.textContent=`Securing a unique seat… ${Math.max(wait,0)}`;if(wait<=0){clearInterval(timer);resolve()}},1000)});const data=await specialApi("unlock",{module_id:sp("specialPasscodeModule").value,passcode:sp("specialPasscodeInput").value,gender});const seat=Number(data.seat_number);if(!seat)throw new Error("Your access was saved, but no theater seat is available.");sp("specialPasscodeForm").hidden=true;sp("specialSeatNumber").textContent=String(seat).padStart(3,"0");sp("specialSeatReveal").querySelector("p").innerHTML=`Please remember your seat number.<br>Entering your course in <b id="specialSeatCountdown">4</b> seconds`;sp("specialSeatReveal").hidden=false;let seconds=4;const timer=setInterval(()=>{seconds-=1;sp("specialSeatCountdown").textContent=Math.max(seconds,0);if(seconds<=0){clearInterval(timer);const join=data.launch_path.includes("?")?"&":"?";location.href=data.launch_path+join+"seat="+seat+"&welcome=1"}},1000)}catch(err){status.textContent=err.message||"Incorrect passcode";btn.disabled=false}});

function adminCourseRow(c){return `<article class="bam-special-row"><div class="bam-special-thumb">${c.logo_url?`<img src="${spEsc(c.logo_url)}" alt="" onerror="this.onerror=null;this.src='assets/images/acl-header-mark.svg'">`:"ACL"}</div><div class="bam-special-copy"><strong>${spEsc(c.title)}</strong><small>${c.released?"Released":"On hold"} · ${c.passcode_required?"Passcode protected":"No passcode"} · ${(c.members||[]).length} member(s)</small><div class="bam-special-members">${(c.members||[]).map(m=>`<div class="bam-special-member"><span>${spEsc(m.name)} · ${spEsc(m.email||"")}</span><button type="button" data-special-kick="${spEsc(c.id)}" data-user="${spEsc(m.id)}">Kick out</button></div>`).join("")}</div></div><div class="bam-special-actions"><button type="button" data-special-edit="${spEsc(c.id)}">Edit</button><a href="basic-admin-questions.html?edition=basic&module=${encodeURIComponent(c.id)}">Questions</a></div></article>`}
function renderSpecialAdmin(){const host=sp("bamSpecialCourseList");if(!host)return;host.innerHTML=specialCourses.length?specialCourses.map(adminCourseRow).join(""):'<div class="bam-empty">No special courses yet.</div>';host.querySelectorAll("[data-special-edit]").forEach(b=>b.onclick=()=>openSpecialEditor(specialCourses.find(c=>c.id===b.dataset.specialEdit)));host.querySelectorAll("[data-special-kick]").forEach(b=>b.onclick=async()=>{if(!confirm("Remove this member from the course?"))return;b.disabled=true;try{await specialApi("kick",{module_id:b.dataset.specialKick,user_id:b.dataset.user});await loadSpecialCourses()}catch(e){alert(e.message||"Could not remove member")}})}
function resetSpecialForm(){const f=sp("specialAdminForm");f?.reset();specialEditing=null;sp("specialAdminId").value="";sp("specialAdminTitleText").textContent="Create special course";sp("specialAdminDelete").hidden=true;sp("specialAdminKeepMembers").checked=true;sp("specialAdminReleased").checked=false}
function openSpecialEditor(c=null){resetSpecialForm();specialEditing=c||null;if(c){sp("specialAdminId").value=c.id;sp("specialAdminTitle").value=c.title||"";sp("specialAdminDescription").value=c.description||"";sp("specialAdminOrder").value=c.display_order||1;sp("specialAdminReleased").checked=!!c.released;sp("specialAdminRemovePasscode").checked=false;sp("specialAdminTitleText").textContent="Edit special course";sp("specialAdminDelete").hidden=false}sp("specialAdminEditor").hidden=false;sp("specialAdminEditor").scrollIntoView({behavior:"smooth",block:"nearest"})}
sp("bamAddSpecialCourse")?.addEventListener("click",()=>openSpecialEditor());
sp("specialAdminCancel")?.addEventListener("click",()=>{sp("specialAdminEditor").hidden=true;resetSpecialForm()});
async function uploadSpecialFile(file,kind){if(!file)return null;if(file.size>8*1024*1024)throw new Error(kind+" must be smaller than 8 MB.");const ext=(file.name.split(".").pop()||"jpg").toLowerCase().replace(/[^a-z0-9]/g,"")||"jpg";const path=`special-courses/${kind}-${Date.now()}-${crypto.randomUUID()}.${ext}`;const {error}=await supabaseClient.storage.from("acl-news").upload(path,file,{upsert:false,contentType:file.type||"image/jpeg"});if(error)throw error;return supabaseClient.storage.from("acl-news").getPublicUrl(path).data.publicUrl}
sp("specialAdminForm")?.addEventListener("submit",async e=>{e.preventDefault();const save=sp("specialAdminSave"),status=sp("specialAdminStatus");save.disabled=true;status.textContent="Saving…";try{const cover=await uploadSpecialFile(sp("specialAdminCover").files?.[0],"cover"),logo=await uploadSpecialFile(sp("specialAdminLogo").files?.[0],"logo");const payload={title:sp("specialAdminTitle").value.trim(),description:sp("specialAdminDescription").value.trim(),display_order:Number(sp("specialAdminOrder").value||1),released:sp("specialAdminReleased").checked,passcode:sp("specialAdminPasscode").value,keep_members:sp("specialAdminKeepMembers").checked,remove_passcode:sp("specialAdminRemovePasscode").checked};if(cover)payload.cover_image_url=cover;if(logo)payload.logo_url=logo;if(specialEditing)payload.module_id=specialEditing.id;await specialApi(specialEditing?"update":"create",payload);sp("specialAdminEditor").hidden=true;resetSpecialForm();await loadSpecialCourses()}catch(err){status.textContent=err.message||"Could not save course"}finally{save.disabled=false}});
sp("specialAdminDelete")?.addEventListener("click",async()=>{if(!specialEditing||!confirm('Delete "'+specialEditing.title+'" and its access records?'))return;try{await specialApi("delete",{module_id:specialEditing.id});sp("specialAdminEditor").hidden=true;resetSpecialForm();await loadSpecialCourses()}catch(e){sp("specialAdminStatus").textContent=e.message||"Could not delete course"}});
async function loadSpecialCourses(attempt=0){
  const token=sessionStorage.getItem("aclLegacyToken")||localStorage.getItem("aclLegacyToken");
  // Migrated members use the Neon Worker immediately. Do not wait for two
  // failing legacy Supabase RPCs before displaying their courses.
  if(token){
    try{
      const response=await fetch("https://acl-neon-api.drmohamedalaa90.workers.dev/learning/special-courses",{
        headers:{Authorization:"Bearer "+token}
      });
      if(!response.ok)throw new Error("Course API HTTP "+response.status);
      const data=await response.json();
      specialCourses=Array.isArray(data.courses)?data.courses:[];
      specialAdmin=JSON.parse(sessionStorage.getItem("aclLegacyProfile")||localStorage.getItem("aclLegacyProfile")||"{}").role==="admin";
      renderSpecialHome();
      renderSpecialAdmin();
      return;
    }catch(err){
      console.warn("SPECIAL COURSES: Neon direct request failed; trying legacy service.",err);
    }
  }
  try{
    await supabaseClient.auth.getSession();
    const data=await specialApi("list");
    specialAdmin=data.admin===true;
    specialCourses=Array.isArray(data.courses)?data.courses:[];
    renderSpecialHome();renderSpecialAdmin();
  }catch(e){
    console.error("SPECIAL COURSES:",e);
    if(sp("basicSpecialCourses"))sp("basicSpecialCourses").innerHTML='<div class="special-course-empty">Special courses are temporarily unavailable.</div>';
    if(sp("bamSpecialCourseList"))sp("bamSpecialCourseList").innerHTML='<div class="bam-empty">Could not load special courses.</div>';
  }
}
void loadSpecialCourses();
