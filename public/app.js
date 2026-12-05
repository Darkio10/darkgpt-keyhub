const $ = id => document.getElementById(id);
let token = "";
async function api(path, options={}) {
  const r = await fetch(path, { ...options, headers: { "Content-Type":"application/json", "Authorization":"Bearer "+token, ...(options.headers||{}) } });
  const data = await r.json().catch(()=>({}));
  if (!r.ok) throw new Error(data.error?.message || data.error || `HTTP ${r.status}`);
  return data;
}
function showStatus(s){ $("status").textContent=s; }
async function refresh(){
  const [providers,clients]=await Promise.all([api("/admin/api/providers"),api("/admin/api/clients")]);
  $("providers").innerHTML = providers.map(p=>`<div class="item"><div><b>${esc(p.id)}</b><small>${esc(p.baseUrl)} · ${p.models.length} modèle(s) · ${p.configured?"clé enregistrée":"non configuré"}</small></div><button data-del="${esc(p.id)}">Supprimer</button></div>`).join("") || "<p class='hint'>Aucun fournisseur configuré.</p>";
  $("clients").innerHTML = clients.map(c=>`<div class="item"><div><b>${esc(c.label)}</b><small>${c.active?"Active":"Révoquée"} · ${new Date(c.createdAt).toLocaleString()}</small></div>${c.active?`<button data-revoke="${esc(c.id)}">Révoquer</button>`:""}</div>`).join("") || "<p class='hint'>Aucune clé client.</p>";
}
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
$("load").onclick=async()=>{token=$("admin").value;try{await refresh();$("dashboard").hidden=false;showStatus("Connecté");}catch(e){showStatus(e.message);}};
$("addProvider").onclick=async()=>{try{await api("/admin/api/providers",{method:"POST",body:JSON.stringify({id:$("pid").value.trim(),baseUrl:$("url").value.trim(),apiKey:$("secret").value,models:$("models").value.split(",").map(x=>x.trim()).filter(Boolean)})});$("secret").value="";showStatus("Fournisseur enregistré");await refresh();}catch(e){showStatus(e.message);}};
$("create").onclick=async()=>{try{const d=await api("/admin/api/clients",{method:"POST",body:JSON.stringify({label:$("label").value})});$("newkey").hidden=false;$("newkey").textContent="Copie cette clé maintenant. Elle ne sera plus affichée : "+d.key;await refresh();}catch(e){showStatus(e.message);}};
document.addEventListener("click",async e=>{try{if(e.target.dataset.del){await api("/admin/api/providers/"+encodeURIComponent(e.target.dataset.del),{method:"DELETE"});await refresh();}if(e.target.dataset.revoke){await api("/admin/api/clients/"+encodeURIComponent(e.target.dataset.revoke)+"/revoke",{method:"POST"});await refresh();}}catch(err){showStatus(err.message);}});
