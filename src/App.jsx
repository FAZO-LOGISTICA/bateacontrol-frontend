import { useState, useCallback, useEffect } from "react";
import { MapContainer, TileLayer, Marker, Circle, Popup, LayerGroup, Tooltip, useMapEvents, GeoJSON, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png",
  iconUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png",
});

const API_URL = "https://kathy-offendible-xavi.ngrok-free.dev";
const CLOUDINARY_CLOUD = "drhceyh7g";
const CLOUDINARY_PRESET = "bateacontrol";

// ngrok (plan gratis) muestra una pagina de advertencia a quien entra por navegador.
// Este header le dice a ngrok que la peticion viene de nuestra app y que la deje pasar directo.
// No afecta nada si el backend esta detras de Cloudflare Tunnel (el header simplemente se ignora).
// Sesion del usuario (dura mientras la pestana este abierta; maximo 12 h en el servidor)
const SESION_KEY = "bc_sesion";
function leerSesion() { try { return JSON.parse(sessionStorage.getItem(SESION_KEY)); } catch { return null; } }
function guardarSesion(s) { sessionStorage.setItem(SESION_KEY, JSON.stringify(s)); }
function borrarSesion() { sessionStorage.removeItem(SESION_KEY); }
(function () {
  const _origFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    if (url.startsWith(API_URL)) {
      const token = leerSesion()?.token;
      init = { ...(init || {}), headers: { ...((init && init.headers) || {}), "ngrok-skip-browser-warning": "true", ...(token ? { Authorization: `Bearer ${token}` } : {}) } };
      // Sesion vencida o usuario desactivado: vuelve a la pantalla de ingreso
      return _origFetch(input, init).then(r => {
        if (r.status === 401 && !url.endsWith("/api/auth/ingresar")) { borrarSesion(); window.dispatchEvent(new Event("bc:sesion-vencida")); }
        return r;
      });
    }
    return _origFetch(input, init);
  };
})();

const C = {
  azul:"#1565C0", azulC:"#1976D2", azulS:"#E3F2FD",
  verde:"#2E7D32", verdeS:"#E8F5E9",
  rojo:"#C62828", rojoS:"#FFEBEE",
  naranja:"#E65100", naranjaS:"#FFF3E0",
  morado:"#6A1B9A", moradoS:"#F3E5F5",
  blanco:"#FFFFFF", fondo:"#F0F4F8",
};

const ESTADOS = {
  pendiente:   { color:"#1565C0", bg:"#E3F2FD", label:"Pendiente"   },
  agrupada:    { color:"#7B1FA2", bg:"#F3E5F5", label:"Agrupada"    },
  asignada:    { color:"#2E7D32", bg:"#E8F5E9", label:"Asignada"    },
  planificado: { color:"#E65100", bg:"#FFF3E0", label:"Planificado" },
  instalada:   { color:"#00838F", bg:"#E0F7FA", label:"Instalada"   },
  completado:  { color:"#2E7D32", bg:"#E8F5E9", label:"Completado"  },
  retirada:    { color:"#37474F", bg:"#ECEFF1", label:"Retirada"    },
  critica:     { color:"#C62828", bg:"#FFEBEE", label:"Crítica"     },
};

const ALERTAS = {
  normal:      { color:"#2E7D32", bg:"#E8F5E9", icon:"✓",  label:"normal"      },
  advertencia: { color:"#E65100", bg:"#FFF3E0", icon:"⚠",  label:"advertencia" },
  critica:     { color:"#C62828", bg:"#FFEBEE", icon:"🔴", label:"crítica"     },
};

async function subirCloudinary(file) {
  const fd = new FormData();
  fd.append("file", file);
  fd.append("upload_preset", CLOUDINARY_PRESET);
  fd.append("cloud_name", CLOUDINARY_CLOUD);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/image/upload`, { method:"POST", body:fd });
  const data = await res.json();
  if (!data.secure_url) throw new Error("Error subiendo imagen");
  return data.secure_url;
}

function Badge({ estado, alerta, small }) {
  const cfg = alerta ? ALERTAS[alerta] : ESTADOS[estado] || ESTADOS.pendiente;
  return (
    <span style={{ display:"inline-flex", alignItems:"center", gap:4, background:cfg.bg, color:cfg.color, padding:small?"2px 8px":"3px 10px", borderRadius:20, fontSize:small?11:12, fontWeight:600, whiteSpace:"nowrap", border:`1px solid ${cfg.color}22` }}>
      {alerta && <span>{cfg.icon}</span>}{cfg.label}
    </span>
  );
}

function EmergenciaBadge({ small }) {
  return (
    <span style={{ display:"inline-flex", alignItems:"center", gap:4, background:"#C62828", color:"#FFF", padding:small?"2px 8px":"3px 10px", borderRadius:20, fontSize:small?10:11, fontWeight:700, whiteSpace:"nowrap", animation:"pulse 1.5s infinite" }}>
      🚨 EMERGENCIA
    </span>
  );
}

function KPICard({ label, value, icon, color, bg, sub }) {
  return (
    <div style={{ background:C.blanco, border:"1px solid #E0E0E0", borderRadius:12, padding:"16px 20px", borderLeft:`4px solid ${color}`, display:"flex", flexDirection:"column", gap:4 }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
        <span style={{ fontSize:12, color:"#666", fontWeight:500 }}>{label}</span>
        <span style={{ fontSize:20, background:bg, borderRadius:8, padding:"3px 7px" }}>{icon}</span>
      </div>
      <div style={{ fontSize:30, fontWeight:700, color, lineHeight:1 }}>{value}</div>
      {sub && <div style={{ fontSize:11, color:"#888" }}>{sub}</div>}
    </div>
  );
}

function Field({ label, required, error, children }) {
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:5 }}>
      <label style={{ fontSize:13, fontWeight:600, color:"#333" }}>{label}{required&&<span style={{ color:C.rojo }}> *</span>}</label>
      {children}
      {error && <span style={{ fontSize:11, color:C.rojo }}>{error}</span>}
    </div>
  );
}

const inp = { padding:"10px 14px", borderRadius:8, border:"1px solid #DDD", fontSize:14, outline:"none", background:"#FFF", width:"100%", boxSizing:"border-box" };

function CheckboxEmergencia({ checked, onChange }) {
  return (
    <div style={{
      display:"flex", alignItems:"center", gap:10, padding:"12px 14px",
      background:checked?"#FFEBEE":"#FAFAFA", border:checked?"2px solid #C62828":"1px solid #DDD",
      borderRadius:10, cursor:"pointer"
    }} onClick={()=>onChange(!checked)}>
      <input type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)} style={{ width:18, height:18, cursor:"pointer" }} />
      <div>
        <div style={{ fontSize:14, fontWeight:700, color:checked?"#C62828":"#333" }}>🚨 Solicitud de Emergencia</div>
        <div style={{ fontSize:11, color:"#888" }}>Aluvión, temporal u otra emergencia — prioridad inmediata, no espera en la fila normal</div>
      </div>
    </div>
  );
}

// ── UPLOADER MÚLTIPLES FOTOS (máx 5) ─────────────────────────────────────────
function MultiFotoUploader({ label, fotos, setFotos, maxFotos=5 }) {
  const [subiendo, setSubiendo] = useState(false);
  const handleAgregar = async (e) => {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    const disponibles = maxFotos - fotos.length;
    const aSubir = files.slice(0, disponibles);
    if (!aSubir.length) return;
    setSubiendo(true);
    const nuevasUrls = [];
    for (const file of aSubir) {
      try {
        const url = await subirCloudinary(file);
        nuevasUrls.push(url);
      } catch { console.error("Error subiendo foto"); }
    }
    setFotos(prev => [...prev, ...nuevasUrls]);
    setSubiendo(false);
    e.target.value = ""; // reset input
  };
  const handleEliminar = (idx) => {
    setFotos(prev => prev.filter((_, i) => i !== idx));
  };
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center" }}>
        <label style={{ fontSize:13, fontWeight:600, color:"#333" }}>{label}</label>
        <span style={{ fontSize:11, color:"#888" }}>{fotos.length}/{maxFotos} fotos</span>
      </div>
      {/* Grid de fotos subidas */}
      {fotos.length > 0 && (
        <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
          {fotos.map((url, i) => (
            <div key={i} style={{ position:"relative", width:80, height:80 }}>
              <img src={url} alt={`foto ${i+1}`} style={{ width:80, height:80, objectFit:"cover", borderRadius:8, border:"2px solid #DDD" }} />
              <button
                onClick={() => handleEliminar(i)}
                style={{
                  position:"absolute", top:-6, right:-6,
                  width:20, height:20, borderRadius:"50%",
                  background:C.rojo, border:"2px solid #FFF",
                  color:"#FFF", fontSize:12, cursor:"pointer",
                  display:"flex", alignItems:"center", justifyContent:"center",
                  lineHeight:1, padding:0
                }}>×</button>
            </div>
          ))}
        </div>
      )}
      {/* Botón agregar fotos */}
      {fotos.length < maxFotos && (
        <label style={{
          display:"flex", alignItems:"center", justifyContent:"center", gap:8,
          padding:"10px 16px", border:`2px dashed #CCC`, borderRadius:10,
          cursor:"pointer", background:"#F8F8F8",
          color:"#888", fontSize:13, fontWeight:500,
          opacity: subiendo ? 0.6 : 1
        }}>
          {subiendo ? (
            <><span>⏳</span> Subiendo fotos...</>
          ) : (
            <><span style={{ fontSize:18 }}>📷</span> Agregar foto ({fotos.length}/{maxFotos})</>
          )}
          <input
            type="file" accept="image/*" multiple
            onChange={handleAgregar}
            disabled={subiendo}
            style={{ display:"none" }}
          />
        </label>
      )}
      {fotos.length >= maxFotos && (
        <div style={{ fontSize:11, color:C.naranja, textAlign:"center" }}>
          ⚠️ Límite de {maxFotos} fotos alcanzado
        </div>
      )}
    </div>
  );
}

function Modal({ titulo, color, onClose, children }) {
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:2000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div style={{ background:"#FFF", borderRadius:16, width:"100%", maxWidth:640, maxHeight:"92vh", overflowY:"auto", boxShadow:"0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding:"20px 24px", background:color, borderRadius:"16px 16px 0 0", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <h2 style={{ margin:0, color:"#FFF", fontSize:17, fontWeight:700 }}>{titulo}</h2>
          <button onClick={onClose} style={{ background:"rgba(255,255,255,0.2)", border:"none", color:"#FFF", width:34, height:34, borderRadius:"50%", cursor:"pointer", fontSize:20 }}>×</button>
        </div>
        <div style={{ padding:24, display:"flex", flexDirection:"column", gap:16 }}>{children}</div>
      </div>
    </div>
  );
}

function SeccionForm({ titulo, color, children }) {
  return (
    <div style={{ background:"#F8FAFE", borderRadius:10, padding:16 }}>
      <h3 style={{ margin:"0 0 12px", fontSize:13, fontWeight:700, color }}>{titulo}</h3>
      {children}
    </div>
  );
}

function SeccionGeorref({ errores, latitud, longitud, set }) {
  return (
    <div style={{ background:"#F0F7FF", borderRadius:10, padding:16, border:"1px solid #BBDEFB" }}>
      <h3 style={{ margin:"0 0 12px", fontSize:13, fontWeight:700, color:C.azul }}>📍 Georreferencia</h3>
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
        <Field label="Latitud" required error={errores.latitud}>
          <input style={{...inp, fontFamily:"monospace", borderColor:errores.latitud?C.rojo:"#DDD"}} value={latitud} onChange={e=>set("latitud",e.target.value)} placeholder="-33.0458" type="number" step="any" />
        </Field>
        <Field label="Longitud" required error={errores.longitud}>
          <input style={{...inp, fontFamily:"monospace", borderColor:errores.longitud?C.rojo:"#DDD"}} value={longitud} onChange={e=>set("longitud",e.target.value)} placeholder="-71.6197" type="number" step="any" />
        </Field>
      </div>
      {latitud && longitud && !isNaN(parseFloat(latitud)) && !isNaN(parseFloat(longitud)) && (
        <div style={{ marginTop:10, padding:"7px 12px", background:"#E3F2FD", borderRadius:8, fontSize:12, color:C.azul, fontFamily:"monospace" }}>
          ✅ {parseFloat(latitud).toFixed(6)}, {parseFloat(longitud).toFixed(6)}
        </div>
      )}
    </div>
  );
}

function BotonesModal({ onClose, onGuardar, guardando, subiendo }) {
  return (
    <div style={{ display:"flex", gap:12, justifyContent:"flex-end", paddingTop:4 }}>
      <button onClick={onClose} style={{ padding:"10px 24px", borderRadius:8, border:"1px solid #DDD", background:"#FFF", fontSize:14, cursor:"pointer" }}>Cancelar</button>
      <button onClick={onGuardar} disabled={guardando||subiendo} style={{ padding:"10px 28px", borderRadius:8, border:"none", background:(guardando||subiendo)?"#888":C.azul, color:"#FFF", fontSize:14, fontWeight:700, cursor:(guardando||subiendo)?"not-allowed":"pointer" }}>
        {guardando?"⏳ Guardando...":subiendo?"⏳ Subiendo foto...":"✅ Guardar"}
      </button>
    </div>
  );
}

// ── MODAL AGREGAR OTRO SERVICIO PARA EL MISMO VECINO ─────────────────────────
function ModalOtroServicio({ vecino, onClose, onAgregarDesmalezado, onAgregarCamino }) {
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:3500, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div style={{ background:"#FFF", borderRadius:16, width:"100%", maxWidth:460, boxShadow:"0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding:"18px 24px", background:"#1565C0", borderRadius:"16px 16px 0 0" }}>
          <h2 style={{ margin:0, color:"#FFF", fontSize:16, fontWeight:700 }}>✅ Solicitud registrada</h2>
          <p style={{ margin:"4px 0 0", color:"#90CAF9", fontSize:13 }}>¿Este vecino también necesita otro servicio además de la batea?</p>
        </div>
        <div style={{ padding:22 }}>
          <div style={{ background:"#E3F2FD", borderRadius:10, padding:"12px 16px", marginBottom:16, fontSize:13, color:"#1565C0" }}>
            <strong>{vecino.nombre_vecino}</strong>
            {vecino.rut && vecino.rut !== "SIN-RUT" && ` — ${vecino.rut}`}
            {vecino.direccion && vecino.direccion !== "Sin dirección" && ` — ${vecino.direccion}`}
          </div>
          <p style={{ fontSize:13, color:"#555", marginBottom:16 }}>
            Si este vecino también necesita desmalezado o arreglo de camino, el sistema pre-llenará sus datos y detectará automáticamente si se puede crear un <strong>Operativo Conjunto</strong>.
          </p>
          <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
            <button onClick={onAgregarDesmalezado} style={{
              padding:"12px 18px", borderRadius:10, border:"none",
              background:C.verde, color:"#FFF", fontSize:14, fontWeight:600, cursor:"pointer",
              display:"flex", alignItems:"center", gap:10
            }}>
              <span style={{ fontSize:20 }}>🌿</span>
              <div style={{ textAlign:"left" }}>
                <div>Agregar Desmalezado</div>
                <div style={{ fontSize:11, opacity:.85 }}>Pre-llenará datos del vecino automáticamente</div>
              </div>
            </button>
            <button onClick={onAgregarCamino} style={{
              padding:"12px 18px", borderRadius:10, border:"none",
              background:C.naranja, color:"#FFF", fontSize:14, fontWeight:600, cursor:"pointer",
              display:"flex", alignItems:"center", gap:10
            }}>
              <span style={{ fontSize:20 }}>🛤️</span>
              <div style={{ textAlign:"left" }}>
                <div>Agregar Arreglo de Camino</div>
                <div style={{ fontSize:11, opacity:.85 }}>Pre-llenará datos del vecino automáticamente</div>
              </div>
            </button>
            <button onClick={onClose} style={{
              padding:"10px 18px", borderRadius:10, border:"1px solid #DDD",
              background:"#FFF", color:"#555", fontSize:13, cursor:"pointer"
            }}>
              No, solo la batea — Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
function ModalBatea({ onClose, onGuardar, vecinoPrelleno }) {
  const [form, setForm] = useState({
    nombre: vecinoPrelleno?.nombre_vecino || "",
    rut: vecinoPrelleno?.rut && vecinoPrelleno.rut !== "SIN-RUT" ? vecinoPrelleno.rut : "",
    direccion: vecinoPrelleno?.direccion && vecinoPrelleno.direccion !== "Sin dirección" ? vecinoPrelleno.direccion : "",
    telefono: vecinoPrelleno?.telefono || "",
    latitud: vecinoPrelleno?.latitud || "",
    longitud: vecinoPrelleno?.longitud || "",
    observaciones: "",
    es_emergencia: false
  });
  const [fotosAntes, setFotosAntes] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [errores, setErrores] = useState({});
  const [alertaHistorial, setAlertaHistorial] = useState(null);
  const [alertaDuplicado, setAlertaDuplicado] = useState(null);
  const [vecinoGuardado, setVecinoGuardado] = useState(null);
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  const verificarRUT = async (rut) => {
    if (rut.length < 9) return;
    try {
      const res = await fetch(`${API_URL}/api/vecinos/${rut}/historial`);
      if (res.ok) { const d=await res.json(); if(d.alerta) setAlertaHistorial(d); else setAlertaHistorial(null); }
    } catch {}
  };
  const validar = () => {
    const e = {};
    if (!form.nombre.trim()) e.nombre="El nombre es obligatorio para identificar la solicitud";
    setErrores(e); return Object.keys(e).length===0;
  };
  const handleGuardar = async () => {
    if (!validar()) return;
    setGuardando(true);
    try {
      const lat = form.latitud && !isNaN(parseFloat(form.latitud)) ? parseFloat(form.latitud) : null;
      const lon = form.longitud && !isNaN(parseFloat(form.longitud)) ? parseFloat(form.longitud) : null;
      const res = await fetch(`${API_URL}/api/solicitudes`, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ nombre_vecino:form.nombre, rut:form.rut||"SIN-RUT", direccion:form.direccion||"Sin dirección", telefono:form.telefono, latitud:lat, longitud:lon, observaciones:form.observaciones, fotos_antes:fotosAntes, es_emergencia:form.es_emergencia })
      });
      const data = await res.json();
      if (!res.ok) { alert("❌ "+(data.detail||"Error")); setGuardando(false); return; }
      // Mostrar advertencia si ya tenía batea pendiente (ya no bloquea, solo avisa)
      if (data.alerta_duplicado) setAlertaDuplicado(data.alerta_duplicado);
      // Guardar vecino para ofrecer otro servicio
      setVecinoGuardado(data);
      onGuardar(data); // actualiza la lista
    } catch { alert("❌ Error de conexión"); }
    setGuardando(false);
  };
  // Si ya guardó, mostrar modal "¿otro servicio?"
  if (vecinoGuardado) {
    return (
      <ModalOtroServicio
        vecino={vecinoGuardado}
        onClose={onClose}
        onAgregarDesmalezado={() => { onClose(); onGuardar({ _abrirDesmalezado: vecinoGuardado }); }}
        onAgregarCamino={() => { onClose(); onGuardar({ _abrirCamino: vecinoGuardado }); }}
      />
    );
  }
  return (
    <Modal titulo="🗑️ Nueva Solicitud de Batea" color={C.azul} onClose={onClose}>
      {alertaHistorial && (
        <div style={{ background:"#FFF3E0", border:"1px solid #FFB300", borderRadius:10, padding:"12px 16px", display:"flex", gap:10 }}>
          <span style={{ fontSize:20 }}>⚠️</span>
          <div>
            <div style={{ fontWeight:700, color:"#E65100", fontSize:13 }}>Vecino con historial de batea</div>
            <div style={{ fontSize:12, color:"#555", marginTop:2 }}>{alertaHistorial.alerta}</div>
          </div>
        </div>
      )}
      {alertaDuplicado && (
        <div style={{ background:"#FFF3E0", border:"1px solid #FFB300", borderRadius:10, padding:"12px 16px", display:"flex", gap:10 }}>
          <span style={{ fontSize:20 }}>⚠️</span>
          <div style={{ fontSize:13, color:"#E65100" }}>{alertaDuplicado} — Se guardó igual, puede tener múltiples servicios.</div>
        </div>
      )}
      {/* Aviso datos incompletos */}
      <div style={{ background:"#E3F2FD", border:"1px solid #90CAF9", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.azul }}>
        💡 Solo el <strong>nombre</strong> es obligatorio. Puedes guardar ahora y completar RUT, coordenadas y fotos después usando <strong>✏️ Editar</strong>.
      </div>
      <CheckboxEmergencia checked={form.es_emergencia} onChange={v=>set("es_emergencia",v)} />
      <SeccionForm titulo="👤 Datos del Vecino" color={C.azul}>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <Field label="Nombre completo" required error={errores.nombre}>
            <input style={{...inp, borderColor:errores.nombre?C.rojo:"#DDD"}} value={form.nombre} onChange={e=>set("nombre",e.target.value)} placeholder="María González Riquelme" />
          </Field>
          <Field label="RUT">
            <input style={inp} value={form.rut} onChange={e=>set("rut",e.target.value)} onBlur={e=>verificarRUT(e.target.value)} placeholder="12.345.678-9 (opcional)" />
          </Field>
          <Field label="Teléfono">
            <input style={inp} value={form.telefono} onChange={e=>set("telefono",e.target.value)} placeholder="+56912345678" />
          </Field>
          <Field label="Dirección">
            <input style={inp} value={form.direccion} onChange={e=>set("direccion",e.target.value)} placeholder="Av. Argentina 1234 (opcional)" />
          </Field>
        </div>
      </SeccionForm>
      <div style={{ background:"#F0F7FF", borderRadius:10, padding:16, border:"1px solid #BBDEFB" }}>
        <h3 style={{ margin:"0 0 8px", fontSize:13, fontWeight:700, color:C.azul }}>📍 Georreferencia <span style={{ fontWeight:400, color:"#888", fontSize:11 }}>(opcional — puedes agregar después)</span></h3>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <Field label="Latitud">
            <input style={{...inp, fontFamily:"monospace"}} value={form.latitud} onChange={e=>set("latitud",e.target.value)} placeholder="-33.0458 (opcional)" type="number" step="any" />
          </Field>
          <Field label="Longitud">
            <input style={{...inp, fontFamily:"monospace"}} value={form.longitud} onChange={e=>set("longitud",e.target.value)} placeholder="-71.6197 (opcional)" type="number" step="any" />
          </Field>
        </div>
        {form.latitud && form.longitud && !isNaN(parseFloat(form.latitud)) && !isNaN(parseFloat(form.longitud)) && (
          <div style={{ marginTop:10, padding:"7px 12px", background:"#E3F2FD", borderRadius:8, fontSize:12, color:C.azul, fontFamily:"monospace" }}>
            ✅ {parseFloat(form.latitud).toFixed(6)}, {parseFloat(form.longitud).toFixed(6)}
          </div>
        )}
      </div>
      <MultiFotoUploader label="📷 Fotos del sector (ANTES) — máx 5, opcional" fotos={fotosAntes} setFotos={setFotosAntes} />
      <Field label="Observaciones">
        <textarea style={{...inp, minHeight:70, resize:"vertical"}} value={form.observaciones} onChange={e=>set("observaciones",e.target.value)} placeholder="Información adicional..." />
      </Field>
      <BotonesModal onClose={onClose} onGuardar={handleGuardar} guardando={guardando} subiendo={false} />
    </Modal>
  );
}
function ModalDesmalezado({ onClose, onGuardar, vecinoPrelleno }) {
  const [form, setForm] = useState({
    nombre: vecinoPrelleno?.nombre_vecino || "",
    rut: vecinoPrelleno?.rut && vecinoPrelleno.rut !== "SIN-RUT" ? vecinoPrelleno.rut : "",
    telefono: vecinoPrelleno?.telefono || "",
    es_recordatorio: false,
    direccion: vecinoPrelleno?.direccion && vecinoPrelleno.direccion !== "Sin dirección" ? vecinoPrelleno.direccion : "",
    descripcion: "", observaciones: "",
    latitud: vecinoPrelleno?.latitud || "",
    longitud: vecinoPrelleno?.longitud || "",
    es_emergencia: false
  });
  const [fotosAntes, setFotosAntes] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [errores, setErrores] = useState({});
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  const validar = () => {
    const e = {};
    if (!form.direccion.trim()) e.direccion="Al menos la dirección es necesaria para ubicar el punto";
    setErrores(e); return Object.keys(e).length===0;
  };
  const handleGuardar = async () => {
    if (!validar()) return;
    setGuardando(true);
    try {
      const lat = form.latitud && !isNaN(parseFloat(form.latitud)) ? parseFloat(form.latitud) : null;
      const lon = form.longitud && !isNaN(parseFloat(form.longitud)) ? parseFloat(form.longitud) : null;
      const res = await fetch(`${API_URL}/api/desmalezados`, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ nombre_solicitante:form.nombre, rut:form.rut||"SIN-RUT", telefono:form.telefono, es_recordatorio:form.es_recordatorio, direccion:form.direccion, descripcion:form.descripcion, observaciones:form.observaciones, latitud:lat, longitud:lon, fotos_antes:fotosAntes, es_emergencia:form.es_emergencia })
      });
      const data = await res.json();
      if (!res.ok) { alert("❌ "+(data.detail||"Error")); setGuardando(false); return; }
      if (data.alerta_conjunto) {
        const confirmar = window.confirm(`${data.alerta_conjunto}\n\n¿Crear Operativo Conjunto automáticamente?`);
        if (confirmar && data.sugerencia_operativo_conjunto) {
          await fetch(`${API_URL}/api/operativos-conjuntos?solicitud_batea_id=${data.sugerencia_operativo_conjunto.batea_id}&desmalezado_id=${data.id}`, { method:"POST" });
          alert("✅ Operativo Conjunto creado exitosamente");
        }
      }
      onGuardar(data);
    } catch { alert("❌ Error de conexión"); }
    setGuardando(false);
  };
  return (
    <Modal titulo="🌿 Nuevo Desmalezado" color={C.verde} onClose={onClose}>
      {vecinoPrelleno && (
        <div style={{ background:"#E8F5E9", border:"1px solid #A5D6A7", borderRadius:10, padding:"10px 14px", display:"flex", gap:8, alignItems:"center" }}>
          <span style={{ fontSize:18 }}>✅</span>
          <div style={{ fontSize:13, color:C.verde }}>
            <strong>Datos prellenados</strong> desde la solicitud de batea de <strong>{vecinoPrelleno.nombre_vecino}</strong> — revisa y ajusta si es necesario.
          </div>
        </div>
      )}
      <div style={{ background:"#E8F5E9", border:"1px solid #A5D6A7", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.verde }}>
        💡 Solo la <strong>dirección</strong> es obligatoria. Las coordenadas y fotos las puedes agregar después con <strong>✏️ Editar</strong>.
      </div>
      <CheckboxEmergencia checked={form.es_emergencia} onChange={v=>set("es_emergencia",v)} />
      <SeccionForm titulo="📋 Datos del Registro" color={C.verde}>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <Field label="Nombre / Referencia">
            <input style={inp} value={form.nombre} onChange={e=>set("nombre",e.target.value)} placeholder="Nombre o referencia interna" />
          </Field>
          <Field label="RUT">
            <input style={inp} value={form.rut} onChange={e=>set("rut",e.target.value)} placeholder="12.345.678-9 (opcional)" />
          </Field>
          <Field label="Teléfono">
            <input style={inp} value={form.telefono} onChange={e=>set("telefono",e.target.value)} placeholder="+56912345678 (opcional)" />
          </Field>
          <Field label="Tipo de registro">
            <div style={{ display:"flex", alignItems:"center", gap:8, padding:"10px 0", cursor:"pointer" }}>
              <input type="checkbox" checked={form.es_recordatorio} onChange={e=>set("es_recordatorio",e.target.checked)} />
              <span style={{ fontSize:14 }}>Recordatorio interno</span>
            </div>
          </Field>
          <Field label="Dirección / Ubicación" required error={errores.direccion}>
            <input style={{...inp, borderColor:errores.direccion?C.rojo:"#DDD"}} value={form.direccion} onChange={e=>set("direccion",e.target.value)} placeholder="Ubicación del desmalezado" />
          </Field>
          <Field label="Descripción">
            <input style={inp} value={form.descripcion} onChange={e=>set("descripcion",e.target.value)} placeholder="Tipo de vegetación, tamaño..." />
          </Field>
          <div style={{ gridColumn:"1/-1" }}>
            <Field label="Observaciones">
              <textarea style={{...inp, minHeight:60, resize:"vertical"}} value={form.observaciones} onChange={e=>set("observaciones",e.target.value)} placeholder="Información adicional..." />
            </Field>
          </div>
        </div>
      </SeccionForm>
      <div style={{ background:"#F0F7FF", borderRadius:10, padding:16, border:"1px solid #BBDEFB" }}>
        <h3 style={{ margin:"0 0 8px", fontSize:13, fontWeight:700, color:C.azul }}>📍 Georreferencia <span style={{ fontWeight:400, color:"#888", fontSize:11 }}>(opcional)</span></h3>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <Field label="Latitud">
            <input style={{...inp, fontFamily:"monospace"}} value={form.latitud} onChange={e=>set("latitud",e.target.value)} placeholder="-33.0458 (opcional)" type="number" step="any" />
          </Field>
          <Field label="Longitud">
            <input style={{...inp, fontFamily:"monospace"}} value={form.longitud} onChange={e=>set("longitud",e.target.value)} placeholder="-71.6197 (opcional)" type="number" step="any" />
          </Field>
        </div>
      </div>
      <MultiFotoUploader label="📷 Fotos ANTES del desmalezado — máx 5, opcional" fotos={fotosAntes} setFotos={setFotosAntes} />
      <div style={{ background:"#E8F5E9", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.verde }}>
        🔧 Si hay una batea pendiente a menos de 100m, el sistema sugerirá crear un Operativo Conjunto automáticamente.
      </div>
      <BotonesModal onClose={onClose} onGuardar={handleGuardar} guardando={guardando} subiendo={false} />
    </Modal>
  );
}
function ModalCamino({ onClose, onGuardar, vecinoPrelleno }) {
  const [form, setForm] = useState({
    nombre: vecinoPrelleno?.nombre_vecino || "",
    rut: vecinoPrelleno?.rut && vecinoPrelleno.rut !== "SIN-RUT" ? vecinoPrelleno.rut : "",
    telefono: vecinoPrelleno?.telefono || "",
    es_recordatorio: false,
    direccion: vecinoPrelleno?.direccion && vecinoPrelleno.direccion !== "Sin dirección" ? vecinoPrelleno.direccion : "",
    tipo_camino: "camino", descripcion_problema: "", observaciones: "",
    prioridad: "normal",
    latitud: vecinoPrelleno?.latitud || "",
    longitud: vecinoPrelleno?.longitud || "",
    es_emergencia: false
  });
  const [fotosAntes, setFotosAntes] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [errores, setErrores] = useState({});
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  const validar = () => {
    const e = {};
    if (!form.direccion.trim()) e.direccion="Al menos la dirección es necesaria";
    setErrores(e); return Object.keys(e).length===0;
  };
  const handleGuardar = async () => {
    if (!validar()) return;
    setGuardando(true);
    try {
      const lat = form.latitud && !isNaN(parseFloat(form.latitud)) ? parseFloat(form.latitud) : null;
      const lon = form.longitud && !isNaN(parseFloat(form.longitud)) ? parseFloat(form.longitud) : null;
      const res = await fetch(`${API_URL}/api/caminos`, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ nombre_solicitante:form.nombre, rut:form.rut||"SIN-RUT", telefono:form.telefono, es_recordatorio:form.es_recordatorio, direccion:form.direccion, tipo_camino:form.tipo_camino, descripcion_problema:form.descripcion_problema, observaciones:form.observaciones, prioridad:form.es_emergencia?"urgente":form.prioridad, latitud:lat, longitud:lon, fotos_antes:fotosAntes, es_emergencia:form.es_emergencia })
      });
      const data = await res.json();
      if (!res.ok) { alert("❌ "+(data.detail||"Error")); setGuardando(false); return; }
      onGuardar(data);
    } catch { alert("❌ Error de conexión"); }
    setGuardando(false);
  };
  return (
    <Modal titulo="🛤️ Nuevo Arreglo de Camino" color={C.naranja} onClose={onClose}>
      {vecinoPrelleno && (
        <div style={{ background:"#FFF3E0", border:"1px solid #FFCC80", borderRadius:10, padding:"10px 14px", display:"flex", gap:8, alignItems:"center" }}>
          <span style={{ fontSize:18 }}>✅</span>
          <div style={{ fontSize:13, color:C.naranja }}>
            <strong>Datos prellenados</strong> desde la solicitud de batea de <strong>{vecinoPrelleno.nombre_vecino}</strong> — revisa y ajusta si es necesario.
          </div>
        </div>
      )}
      <div style={{ background:"#FFF3E0", border:"1px solid #FFCC80", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.naranja }}>
        💡 Solo la <strong>dirección</strong> es obligatoria. Completa el resto después con ✏️ Editar.
      </div>
      <CheckboxEmergencia checked={form.es_emergencia} onChange={v=>set("es_emergencia",v)} />
      <SeccionForm titulo="📋 Datos del Registro" color={C.naranja}>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <Field label="Nombre / Referencia">
            <input style={inp} value={form.nombre} onChange={e=>set("nombre",e.target.value)} placeholder="Nombre o referencia interna" />
          </Field>
          <Field label="RUT">
            <input style={inp} value={form.rut} onChange={e=>set("rut",e.target.value)} placeholder="12.345.678-9 (opcional)" />
          </Field>
          <Field label="Teléfono">
            <input style={inp} value={form.telefono} onChange={e=>set("telefono",e.target.value)} placeholder="+56912345678 (opcional)" />
          </Field>
          <Field label="Tipo de registro">
            <div style={{ display:"flex", alignItems:"center", gap:8, padding:"10px 0", cursor:"pointer" }}>
              <input type="checkbox" checked={form.es_recordatorio} onChange={e=>set("es_recordatorio",e.target.checked)} />
              <span style={{ fontSize:14 }}>Recordatorio interno</span>
            </div>
          </Field>
          <Field label="Dirección / Ubicación" required error={errores.direccion}>
            <input style={{...inp, borderColor:errores.direccion?C.rojo:"#DDD"}} value={form.direccion} onChange={e=>set("direccion",e.target.value)} placeholder="Nombre del pasaje, calle o camino" />
          </Field>
          <Field label="Tipo de vía">
            <select style={inp} value={form.tipo_camino} onChange={e=>set("tipo_camino",e.target.value)}>
              <option value="camino">Camino</option>
              <option value="pasaje">Pasaje</option>
              <option value="escalera">Escalera</option>
              <option value="calle">Calle</option>
              <option value="acceso">Acceso vehicular</option>
            </select>
          </Field>
          <Field label="Prioridad">
            <select style={inp} value={form.prioridad} onChange={e=>set("prioridad",e.target.value)} disabled={form.es_emergencia}>
              <option value="normal">Normal</option>
              <option value="alta">Alta</option>
              <option value="urgente">Urgente</option>
            </select>
          </Field>
          <Field label="Descripción del problema">
            <input style={inp} value={form.descripcion_problema} onChange={e=>set("descripcion_problema",e.target.value)} placeholder="Bache, derrumbe, erosión..." />
          </Field>
          <div style={{ gridColumn:"1/-1" }}>
            <Field label="Observaciones">
              <textarea style={{...inp, minHeight:60, resize:"vertical"}} value={form.observaciones} onChange={e=>set("observaciones",e.target.value)} placeholder="Información adicional..." />
            </Field>
          </div>
        </div>
      </SeccionForm>
      <div style={{ background:"#F0F7FF", borderRadius:10, padding:16, border:"1px solid #BBDEFB" }}>
        <h3 style={{ margin:"0 0 8px", fontSize:13, fontWeight:700, color:C.azul }}>📍 Georreferencia <span style={{ fontWeight:400, color:"#888", fontSize:11 }}>(opcional)</span></h3>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <Field label="Latitud">
            <input style={{...inp, fontFamily:"monospace"}} value={form.latitud} onChange={e=>set("latitud",e.target.value)} placeholder="-33.0458 (opcional)" type="number" step="any" />
          </Field>
          <Field label="Longitud">
            <input style={{...inp, fontFamily:"monospace"}} value={form.longitud} onChange={e=>set("longitud",e.target.value)} placeholder="-71.6197 (opcional)" type="number" step="any" />
          </Field>
        </div>
      </div>
      <MultiFotoUploader label="📷 Fotos ANTES del arreglo — máx 5, opcional" fotos={fotosAntes} setFotos={setFotosAntes} />
      <div style={{ background:"#FFF3E0", border:"1px solid #FFCC80", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.naranja }}>
        💡 Solo la dirección es obligatoria. Completa el resto después con ✏️ Editar.
      </div>
      <BotonesModal onClose={onClose} onGuardar={handleGuardar} guardando={guardando} subiendo={false} />
    </Modal>
  );
}
function Sidebar({ activeView, setActiveView, usuario, onSalir, onClave }) {
  const items = [
    { id:"dashboard",    icon:"📊", label:"Dashboard"        },
    { id:"visitas",      icon:"🧭", label:"Visitas Técnicas" },
    { id:"bateas",       icon:"🗑️", label:"Bateas"           },
    { id:"desmalezados", icon:"🌿", label:"Desmalezados"     },
    { id:"caminos",      icon:"🛤️", label:"Arreglo Caminos"  },
    { id:"operativos",   icon:"🔧", label:"Op. Conjuntos"    },
    { id:"op_central",   icon:"🏛️", label:"Op. Central"      },
    { id:"mapa",         icon:"🗺️", label:"Mapa Operacional" },
    { id:"alertas",      icon:"🔔", label:"Alertas"          },
    { id:"reportes",     icon:"📄", label:"Reportes"         },
    { id:"aseo",         icon:"♻️", label:"Reportes Aseo"    },
    { id:"secretario",   icon:"🤖", label:"Asistente"        },
    ...(usuario?.rol === "admin" ? [{ id:"usuarios", icon:"👥", label:"Usuarios" }] : []),
  ];
  return (
    <div style={{ width:220, minHeight:"100vh", background:"#0D2137", display:"flex", flexDirection:"column", flexShrink:0 }}>
      <div style={{ padding:"22px 20px 18px", borderBottom:"1px solid #1E3A5F" }}>
        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
          <div style={{ width:38, height:38, background:C.azulC, borderRadius:10, display:"flex", alignItems:"center", justifyContent:"center", fontSize:20 }}>🗑️</div>
          <div>
            <div style={{ color:"#FFF", fontWeight:700, fontSize:15 }}>BateaControl</div>
            <div style={{ color:"#7FB3D3", fontSize:11 }}>Sistema Municipal v2</div>
          </div>
        </div>
      </div>
      <nav style={{ padding:"10px 8px", flex:1 }}>
        {items.map(item => (
          <button key={item.id} onClick={() => setActiveView(item.id)} style={{
            width:"100%", display:"flex", alignItems:"center", gap:10,
            padding:"9px 14px", margin:"2px 0", borderRadius:8,
            background: activeView===item.id ? "rgba(25,118,210,0.3)" : "transparent",
            border: activeView===item.id ? "1px solid rgba(25,118,210,0.5)" : "1px solid transparent",
            color: activeView===item.id ? "#90CAF9" : "#B0C4DE",
            cursor:"pointer", textAlign:"left", fontSize:13,
            fontWeight: activeView===item.id ? 600 : 400,
          }}>
            <span style={{ fontSize:16 }}>{item.icon}</span>{item.label}
          </button>
        ))}
      </nav>
      <div style={{ padding:"14px 20px", borderTop:"1px solid #1E3A5F" }}>
        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
          <div style={{ width:30, height:30, background:C.azulC, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:13, color:"#FFF", fontWeight:700 }}>{(usuario?.nombre || "?").charAt(0).toUpperCase()}</div>
          <div style={{ minWidth:0 }}>
            <div style={{ color:"#FFF", fontSize:12, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{usuario?.nombre}</div>
            <div style={{ color:"#7FB3D3", fontSize:10 }}>{usuario?.rol === "admin" ? "Administrador" : "Operador"}</div>
          </div>
        </div>
        <div style={{ display:"flex", gap:6, marginTop:10 }}>
          <button onClick={onClave} style={{ flex:1, padding:"6px 0", borderRadius:6, border:"1px solid #1E3A5F", background:"transparent", color:"#B0C4DE", fontSize:11, cursor:"pointer" }}>🔑 Clave</button>
          <button onClick={onSalir} style={{ flex:1, padding:"6px 0", borderRadius:6, border:"1px solid #1E3A5F", background:"transparent", color:"#B0C4DE", fontSize:11, cursor:"pointer" }}>Salir</button>
        </div>
      </div>
    </div>
  );
}
function TablaGenerica({ columnas, filas, total }) {
  return (
    <div style={{ background:C.blanco, borderRadius:12, border:"1px solid #E0E0E0", overflow:"hidden" }}>
      <div style={{ overflowX:"auto" }}>
        <table style={{ width:"100%", borderCollapse:"collapse" }}>
          <thead>
            <tr style={{ background:"#F8FAFE" }}>
              {columnas.map(h => <th key={h} style={{ padding:"11px 14px", textAlign:"left", fontSize:12, fontWeight:600, color:"#555", borderBottom:"1px solid #E0E0E0", whiteSpace:"nowrap" }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {filas.length===0 ? (
              <tr><td colSpan={columnas.length} style={{ padding:40, textAlign:"center", color:"#888", fontSize:14 }}>No hay registros</td></tr>
            ) : filas.map(fila => (
              <tr key={fila.key} onClick={fila.onClick} style={{ background:fila.critica?"#FFFAFA":fila.par?"#FFF":"#FAFAFA", borderBottom:"1px solid #F0F0F0", borderLeft:fila.critica?`3px solid ${C.rojo}`:"3px solid transparent", cursor:fila.onClick?"pointer":"default" }}>
                {fila.celdas.map((celda,i) => <td key={i} style={{ padding:"9px 14px" }}>{celda}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ padding:"10px 20px", borderTop:"1px solid #E0E0E0", fontSize:12, color:"#888" }}>{filas.length} de {total} registros</div>
    </div>
  );
}
// ── DASHBOARD — SOLO VISUALIZACIÓN ───────────────────────────────────────────
function ViewDashboard({ kpis, stats, setActiveView, solicitudes, desmalezados, caminos, visitas, aseoCasos, aseoResumen }) {
  const s = stats || {};
  const b = s.bateas || {}, d = s.desmalezados || {}, c = s.caminos || {};
  const oce = s.op_centrales || {};
  const ar = aseoResumen || {};
  const ir = (v) => setActiveView && setActiveView(v);

  const bateasPend = (solicitudes || []).filter(x => x.estado === "pendiente");
  const desPend = (desmalezados || []).filter(x => x.estado === "pendiente");
  const camPend = (caminos || []).filter(x => x.estado === "pendiente");
  const aseoPend = (aseoCasos || []).filter(x => x.estado === "pendiente");

  const items = [];
  bateasPend.forEach(x => items.push({ view:"bateas", icon:"🗑️", folio:x.folio, titulo:x.nombre_vecino||"Sin nombre", sub:x.direccion, dias:x.dias_pendiente||0, emerg:!!x.es_emergencia, color:C.azul }));
  desPend.forEach(x => items.push({ view:"desmalezados", icon:"🌿", folio:x.folio, titulo:x.nombre_solicitante||"Registro", sub:x.direccion, dias:x.dias_pendiente||0, emerg:!!x.es_emergencia, color:C.verde }));
  camPend.forEach(x => items.push({ view:"caminos", icon:"🛤️", folio:x.folio, titulo:x.nombre_solicitante||x.tipo_camino||"Camino", sub:x.direccion, dias:x.dias_pendiente||0, emerg:(!!x.es_emergencia)||x.prioridad==="urgente", color:C.naranja }));
  aseoPend.forEach(x => items.push({ view:"aseo", icon:"♻️", folio:x.folio, titulo:x.tipo_texto||x.tipo, sub:x.sector||"Laguna Verde", dias:x.dias_pendiente||0, emerg:x.tipo==="denuncia_anonima", color:"#00796B" }));
  items.sort((a2,b2) => (b2.emerg?1:0)-(a2.emerg?1:0) || (b2.dias||0)-(a2.dias||0));
  const top = items.slice(0, 12);
  const totalEmergencias = items.filter(x => x.emerg).length;

  const Kpi = ({ label, value, icon, color, bg, sub, view }) => (
    <div onClick={()=>view&&ir(view)} style={{ background:"#FFF", borderRadius:12, padding:"16px 18px", borderLeft:`4px solid ${color}`, border:"1px solid #E8E8E8", cursor:view?"pointer":"default" }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:8 }}>
        <span style={{ fontSize:11, fontWeight:600, color:"#888", textTransform:"uppercase", letterSpacing:.5 }}>{label}</span>
        <span style={{ fontSize:22, background:bg, borderRadius:8, padding:"3px 7px" }}>{icon}</span>
      </div>
      <div style={{ fontSize:34, fontWeight:800, color, lineHeight:1 }}>{value ?? 0}</div>
      {sub && <div style={{ fontSize:11, color:"#888", marginTop:4 }}>{sub}{view && <span style={{ color, fontWeight:700 }}> →</span>}</div>}
    </div>
  );

  const Modulo = ({ emoji, titulo, color, bg, view, filas }) => (
    <div onClick={()=>ir(view)} style={{ background:"#FFF", borderRadius:12, border:"1px solid #E8E8E8", overflow:"hidden", cursor:"pointer" }}>
      <div style={{ padding:"11px 18px", background:bg, borderBottom:`2px solid ${color}`, display:"flex", alignItems:"center", justifyContent:"space-between" }}>
        <div style={{ display:"flex", alignItems:"center", gap:8 }}><span style={{ fontSize:17 }}>{emoji}</span><span style={{ fontSize:13, fontWeight:700, color }}>{titulo}</span></div>
        <span style={{ fontSize:12, color, fontWeight:700 }}>Abrir →</span>
      </div>
      <div style={{ padding:"8px 18px 14px" }}>
        {filas.map(([lab,val,col]) => (
          <div key={lab} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"7px 0", borderBottom:"1px solid #F5F5F5" }}>
            <span style={{ fontSize:13, color:"#555" }}>{lab}</span>
            <span style={{ fontSize:15, fontWeight:700, color:col }}>{val ?? 0}</span>
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div style={{ padding:28, background:C.fondo, minHeight:"100vh" }}>
      <div style={{ marginBottom:20 }}>
        <h1 style={{ margin:0, fontSize:22, fontWeight:700, color:"#1A2A3A" }}>🎯 Centro de Operaciones</h1>
        <p style={{ margin:"4px 0 0", color:"#666", fontSize:14 }}>{new Date().toLocaleDateString("es-CL",{weekday:"long",year:"numeric",month:"long",day:"numeric"})}</p>
      </div>

      {totalEmergencias > 0 && (
        <div onClick={()=>ir("alertas")} style={{ background:"#C62828", color:"#FFF", borderRadius:12, padding:"14px 20px", marginBottom:18, display:"flex", alignItems:"center", gap:14, cursor:"pointer" }}>
          <span style={{ fontSize:28 }}>🚨</span>
          <div style={{ flex:1 }}>
            <div style={{ fontWeight:800, fontSize:16 }}>{totalEmergencias} emergencia(s) pendiente(s)</div>
            <div style={{ fontSize:12, opacity:.9 }}>Requieren atención inmediata · clic para ver todas →</div>
          </div>
        </div>
      )}

      <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:14, marginBottom:22 }}>
        <Kpi label="Emergencias" value={totalEmergencias} icon="🚨" color={C.rojo} bg={C.rojoS} sub="Ver alertas" view="alertas" />
        <Kpi label="Bateas pendientes" value={bateasPend.length} icon="🗑️" color={C.azul} bg={C.azulS} sub="Por asignar" view="bateas" />
        <Kpi label="Aseo pendientes" value={ar.pendientes ?? aseoPend.length} icon="♻️" color="#00796B" bg="#E0F2F1" sub="Reportes vecinos" view="aseo" />
        <Kpi label="Realizados" value={s.total_realizados} icon="✅" color="#1B5E20" bg="#E8F5E9" sub="Todos los servicios" />
      </div>

      <div style={{ background:"#FFF", borderRadius:12, border:"1px solid #E8E8E8", marginBottom:22, overflow:"hidden" }}>
        <div style={{ padding:"14px 20px", borderBottom:"1px solid #EEE", display:"flex", alignItems:"center", justifyContent:"space-between" }}>
          <h3 style={{ margin:0, fontSize:15, fontWeight:800, color:"#1A2A3A" }}>🔥 Qué necesita atención</h3>
          <span style={{ fontSize:12, color:"#888" }}>{items.length} pendiente(s){items.length>top.length?` · mostrando ${top.length}`:""}</span>
        </div>
        {top.length === 0 ? (
          <div style={{ padding:30, textAlign:"center", color:"#888", fontSize:14 }}>✅ Nada urgente pendiente. ¡Al día!</div>
        ) : top.map((it,i) => (
          <div key={it.view+it.folio+i} onClick={()=>ir(it.view)} style={{ display:"flex", alignItems:"center", gap:12, padding:"11px 20px", borderBottom:"1px solid #F3F3F3", cursor:"pointer", background: it.emerg?"#FFF6F6":"#FFF" }}>
            <span style={{ fontSize:20 }}>{it.icon}</span>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
                <span style={{ fontFamily:"monospace", fontWeight:700, fontSize:12, color:it.color }}>{it.folio}</span>
                <span style={{ fontSize:13, fontWeight:600 }}>{it.titulo}</span>
                {it.emerg && <span style={{ background:"#C62828", color:"#FFF", fontSize:10, fontWeight:700, padding:"1px 7px", borderRadius:10 }}>🚨 EMERGENCIA</span>}
              </div>
              <div style={{ fontSize:12, color:"#777", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{it.sub||"—"}</div>
            </div>
            <div style={{ textAlign:"right", whiteSpace:"nowrap" }}>
              <div style={{ fontSize:16, fontWeight:800, color: it.dias>=20?C.rojo : it.dias>=7?C.naranja : "#999" }}>{it.dias}d</div>
              <div style={{ fontSize:10, color:"#aaa" }}>esperando</div>
            </div>
          </div>
        ))}
      </div>

      <h3 style={{ margin:"0 0 12px", fontSize:14, fontWeight:700, color:"#333" }}>📂 Resumen por servicio <span style={{ fontWeight:400, color:"#999", fontSize:12 }}>(clic para abrir)</span></h3>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(260px, 1fr))", gap:16 }}>
        <Modulo emoji="🗑️" titulo="Bateas" color={C.azul} bg={C.azulS} view="bateas" filas={[["Pendientes",b.pendientes,C.naranja],["Asignadas",b.asignadas,C.azul],["Completadas",(b.instaladas||0)+(b.completadas||0),C.verde],["🚨 Emergencias",b.emergencias,C.rojo]]} />
        <Modulo emoji="🌿" titulo="Desmalezados" color={C.verde} bg={C.verdeS} view="desmalezados" filas={[["Pendientes",d.pendientes,C.naranja],["Asignados",d.asignados,C.azul],["Completados",d.completados,C.verde],["🚨 Emergencias",d.emergencias,C.rojo]]} />
        <Modulo emoji="🛤️" titulo="Arreglo Caminos" color={C.naranja} bg={C.naranjaS} view="caminos" filas={[["Pendientes",c.pendientes,C.naranja],["Asignados",c.asignados,C.azul],["Completados",c.completados,C.verde],["🚨 Emergencias",c.emergencias,C.rojo]]} />
        <Modulo emoji="♻️" titulo="Reportes Aseo" color="#00796B" bg="#E0F2F1" view="aseo" filas={[["Pendientes",ar.pendientes,C.rojo],["En gestión",ar.en_curso,C.naranja],["Cerrados",ar.completados,C.verde],["🚨 Denuncias",ar.denuncias,C.morado]]} />
        <Modulo emoji="🏛️" titulo="Op. Central" color="#1B5E20" bg="#E8F5E9" view="op_central" filas={[["Total",oce.total,"#1B5E20"],["En ejecución",oce.en_ejecucion,C.naranja],["Completados",oce.completados,C.verde],["🚨 Emergencias",oce.emergencias,C.rojo]]} />
        <Modulo emoji="🧭" titulo="Visitas Técnicas" color={C.morado} bg={C.moradoS} view="visitas" filas={[["Total",(visitas||[]).length,C.morado],["Pendientes",(visitas||[]).filter(v=>v.estado==="pendiente").length,C.naranja]]} />
      </div>
    </div>
  );
}
// ── MODAL DETALLE (solo lectura, se abre al pinchar una solicitud) ──────────
function DetalleFila({ label, valor, ancho }) {
  return (
    <div style={{ gridColumn: ancho ? "1/-1" : "auto" }}>
      <div style={{ fontSize:11, color:"#888", fontWeight:600, textTransform:"uppercase", letterSpacing:.3, marginBottom:3 }}>{label}</div>
      <div style={{ fontSize:14, color:"#1A2A3A", whiteSpace:"pre-wrap" }}>{valor || "—"}</div>
    </div>
  );
}
function ModalDetalleSolicitud({ solicitud, onClose }) {
  const s = solicitud;
  const tieneCoords = s.latitud && s.longitud;
  return (
    <Modal titulo={`🗑️ Detalle de Solicitud — ${s.folio}`} color={s.es_emergencia?C.rojo:C.azul} onClose={onClose}>
      {s.es_emergencia && <EmergenciaBadge />}
      <div style={{ display:"flex", gap:10, alignItems:"center" }}>
        <Badge estado={s.estado} />
        <Badge alerta={s.nivel_alerta} />
        <span style={{ fontSize:12, color:"#888" }}>{s.dias_pendiente} días pendiente</span>
      </div>
      <SeccionForm titulo="📋 Datos del Vecino" color={C.azul}>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <DetalleFila label="Nombre completo" valor={s.nombre_vecino} />
          <DetalleFila label="RUT" valor={s.rut} />
          <DetalleFila label="Teléfono / Contacto" valor={s.telefono} />
          <DetalleFila label="Fecha de solicitud" valor={s.fecha_solicitud} />
          <DetalleFila label="Dirección" valor={s.direccion} ancho />
          <DetalleFila label="Georreferencia" ancho valor={tieneCoords ? `${parseFloat(s.latitud).toFixed(6)}, ${parseFloat(s.longitud).toFixed(6)}` : "Sin coordenadas registradas"} />
          {tieneCoords && (
            <div style={{ gridColumn:"1/-1" }}>
              <a href={`https://www.google.com/maps?q=${s.latitud},${s.longitud}`} target="_blank" rel="noreferrer" style={{ fontSize:12, color:C.azul, fontWeight:600 }}>📍 Ver ubicación en Google Maps →</a>
            </div>
          )}
        </div>
      </SeccionForm>
      <SeccionForm titulo="📝 Lo que solicita / Observaciones" color={C.naranja}>
        <div style={{ fontSize:14, color:"#1A2A3A", whiteSpace:"pre-wrap", lineHeight:1.5 }}>{s.observaciones || "Sin observaciones registradas — solicita batea comunitaria."}</div>
      </SeccionForm>
      {(s.tuvo_batea_antes || s.numero_batea || s.grupo_id) && (
        <SeccionForm titulo="📚 Historial / Asignación" color={C.morado}>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
            {s.numero_batea && <DetalleFila label="N° Batea asignada" valor={s.numero_batea} />}
            {s.grupo_id && <DetalleFila label="Grupo territorial" valor={s.grupo_id} />}
            {(s.historial_previo||[]).length>0 && (
              <div style={{ gridColumn:"1/-1" }}>
                <div style={{ fontSize:11, color:"#888", fontWeight:600, textTransform:"uppercase", marginBottom:6 }}>Bateas anteriores en esta dirección</div>
                {s.historial_previo.map((h,i)=>(
                  <div key={i} style={{ fontSize:12, color:"#555", padding:"4px 0", borderBottom:"1px solid #F0F0F0" }}>
                    Batea {h.numero_batea} — {h.fecha_asignacion} ({h.dias_uso} días de uso)
                  </div>
                ))}
              </div>
            )}
          </div>
        </SeccionForm>
      )}
      {(s.fotos_antes||[]).length>0 && (
        <SeccionForm titulo="📷 Fotos" color={C.azul}>
          <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:10 }}>
            {s.fotos_antes.map((url,i)=>(
              <a key={i} href={url} target="_blank" rel="noreferrer">
                <img src={url} alt="foto" style={{ width:"100%", height:100, objectFit:"cover", borderRadius:8, border:"1px solid #DDD" }} />
              </a>
            ))}
          </div>
        </SeccionForm>
      )}
      <div style={{ display:"flex", justifyContent:"flex-end" }}>
        <button onClick={onClose} style={{ padding:"10px 24px", borderRadius:8, border:"1px solid #DDD", background:"#FFF", fontSize:14, cursor:"pointer" }}>Cerrar</button>
      </div>
    </Modal>
  );
}
// ── EXPORTAR LISTA A EXCEL (CSV) Y PDF (para llevar en papel a terreno) ──────
function exportarListaExcel(filas, columnas, nombreArchivo) {
  const escapar = (v) => {
    const s = (v===null||v===undefined) ? "" : String(v);
    if (/[",\n;]/.test(s)) return `"${s.replace(/"/g,'""')}"`;
    return s;
  };
  const encabezado = columnas.map(escapar).join(";");
  const filasCsv = filas.map(f => f.map(escapar).join(";"));
  const contenido = "﻿" + [encabezado, ...filasCsv].join("\r\n");
  const blob = new Blob([contenido], { type:"text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nombreArchivo;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
function exportarListaPDF(filas, columnas, titulo, nombreArchivo) {
  const hoy = new Date().toLocaleDateString("es-CL", { weekday:"long", year:"numeric", month:"long", day:"numeric" });
  const filasHtml = filas.map(f => `<tr>${f.map(v=>`<td>${(v===null||v===undefined||v==="")?"—":String(v).replace(/</g,"&lt;")}</td>`).join("")}</tr>`).join("");
  const encabezadoHtml = columnas.map(c=>`<th>${c}</th>`).join("");
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>${titulo}</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"></script>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#1a1a1a;background:#FFF}
.page{padding:24px}
.header{border-bottom:3px solid #1565C0;padding-bottom:14px;margin-bottom:18px;display:flex;justify-content:space-between;align-items:center}
.titulo{font-size:19px;font-weight:bold;color:#1565C0}
.subtitulo{font-size:12px;color:#555;margin-top:3px}
table{width:100%;border-collapse:collapse}
th{background:#F0F4F8;padding:8px 10px;text-align:left;font-size:11px;font-weight:700;color:#333;border-bottom:2px solid #DDD;white-space:nowrap}
td{padding:7px 10px;font-size:11px;border-bottom:1px solid #EEE;vertical-align:top}
tr:nth-child(even) td{background:#FAFBFC}
.toolbar{position:sticky;top:0;background:#FFF;padding:14px;text-align:center;border-bottom:1px solid #DDD;margin-bottom:10px}
#btn-pdf{background:#1565C0;color:#FFF;border:none;padding:10px 26px;border-radius:8px;font-size:14px;font-weight:700;cursor:pointer}
.footer{margin-top:18px;padding-top:10px;border-top:1px solid #DDD;font-size:10px;color:#999;text-align:center}
@media print{.toolbar{display:none}}
</style></head><body>
<div class="toolbar">
  <button id="btn-pdf" onclick="descargarPDF()">⬇️ Descargar PDF</button>
  <div id="estado-btn" style="font-size:12px;color:#888;margin-top:6px;"></div>
</div>
<div id="contenido-pdf">
<div class="page">
  <div class="header">
    <div>
      <div class="titulo">${titulo}</div>
      <div class="subtitulo">BateaControl — Sistema Municipal · Generado el ${hoy}</div>
    </div>
    <div class="subtitulo">${filas.length} registro(s)</div>
  </div>
  <table><thead><tr>${encabezadoHtml}</tr></thead><tbody>${filasHtml}</tbody></table>
  <div class="footer">BateaControl — Sistema Municipal de Gestión Territorial</div>
</div>
</div>
<script>
function descargarPDF(){
  const btn=document.getElementById('btn-pdf'); const estado=document.getElementById('estado-btn');
  btn.disabled=true; btn.textContent='⏳ Generando PDF...';
  const elemento=document.getElementById('contenido-pdf');
  html2pdf().set({
    margin:[8,8,8,8], filename:'${nombreArchivo}',
    image:{ type:'jpeg', quality:0.92 },
    html2canvas:{ scale:2, useCORS:true, logging:false },
    jsPDF:{ unit:'mm', format:'a4', orientation:'landscape' }
  }).from(elemento).save().then(()=>{
    btn.disabled=false; btn.textContent='⬇️ Descargar PDF';
    estado.textContent='✅ PDF descargado correctamente';
    setTimeout(()=>{estado.textContent='';},4000);
  });
}
</script>
</body></html>`;
  const ventana = window.open("", "_blank", "width=1000,height=800,scrollbars=yes");
  if (ventana) { ventana.document.write(html); ventana.document.close(); }
}
// ── PESTAÑAS POR ETAPA: Pendientes / En curso / Realizadas ───────────────────
function grupoEstado(estado) {
  if (["completado","retirada","finalizada"].includes(estado)) return "realizadas";
  if (["pendiente","critica","agrupada"].includes(estado) || !estado) return "pendientes";
  return "en_curso";
}
function TabsEtapa({ valor, onChange, lista, color }) {
  const cuenta = (g) => lista.filter(x => grupoEstado(x.estado) === g).length;
  const tabs = [
    { id:"pendientes", label:"⏳ Pendientes", sub:"por asignar" },
    { id:"en_curso",   label:"🚧 En curso",   sub:"asignadas" },
    { id:"realizadas", label:"✅ Realizadas", sub:"historial" },
  ];
  return (
    <div style={{ display:"flex", gap:8, marginBottom:16, flexWrap:"wrap" }}>
      {tabs.map(t => (
        <button key={t.id} onClick={()=>onChange(t.id)} style={{
          padding:"9px 18px", borderRadius:10, fontSize:13, fontWeight:700, cursor:"pointer",
          background: valor===t.id ? color : "#FFF",
          color: valor===t.id ? "#FFF" : "#555",
          border: valor===t.id ? `2px solid ${color}` : "1px solid #DDD"
        }}>
          {t.label} <span style={{ opacity:.8 }}>({cuenta(t.id)})</span>
          <span style={{ display:"block", fontSize:10, fontWeight:500, opacity:.8 }}>{t.sub}</span>
        </button>
      ))}
    </div>
  );
}
function ViewBateas({ solicitudes, onNueva, loading, onAsignarBatea, clustering, onRecargar }) {
  const [tab, setTab] = useState("pendientes");
  const [filtro, setFiltro] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const [editando, setEditando] = useState(null); // registro seleccionado para editar
  const [verDetalle, setVerDetalle] = useState(null); // registro seleccionado para ver detalle
  const filtradas = solicitudes.filter(s => {
    const mT = busqueda!=="" || grupoEstado(s.estado)===tab; // al buscar, se busca en todas las etapas
    const mE = filtro==="todos"||s.estado===filtro;
    const mB = busqueda===""||[s.nombre_vecino,s.direccion,s.folio,s.rut].some(v=>(v||"").toLowerCase().includes(busqueda.toLowerCase()));
    return mT&&mE&&mB;
  });
  const columnasExport = ["Folio","Nombre","Contacto","Dirección","Georreferencia","Lo Solicitado","Estado"];
  const filasExport = () => filtradas.map(s => [
    s.folio, s.nombre_vecino, s.telefono||"—", s.direccion,
    (s.latitud&&s.longitud) ? `${parseFloat(s.latitud).toFixed(6)}, ${parseFloat(s.longitud).toFixed(6)}` : "Sin coordenadas",
    s.observaciones || "Solicita batea comunitaria",
    ESTADOS[s.estado]?.label || s.estado
  ]);
  const fechaArchivo = new Date().toLocaleDateString("es-CL").replace(/\//g,"-");
  return (
    <div style={{ padding:28 }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:24 }}>
        <h1 style={{ margin:0, fontSize:22, fontWeight:700, color:"#1A2A3A" }}>🗑️ Solicitudes de Batea</h1>
        <div style={{ display:"flex", gap:10 }}>
          <button onClick={()=>exportarListaExcel(filasExport(), columnasExport, `Solicitudes_Bateas_${fechaArchivo}.csv`)} style={{ background:"#E8F5E9", color:C.verde, border:`1px solid ${C.verde}33`, borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>📊 Excel</button>
          <button onClick={()=>exportarListaPDF(filasExport(), columnasExport, "Solicitudes de Batea — Listado", `Solicitudes_Bateas_${fechaArchivo}.pdf`)} style={{ background:"#FFEBEE", color:C.rojo, border:`1px solid ${C.rojo}33`, borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>📄 PDF</button>
          <button onClick={()=>onAsignarBatea()} disabled={clustering} style={{ background:clustering?"#888":C.azul, color:"#FFF", border:"none", borderRadius:8, padding:"10px 18px", fontSize:13, fontWeight:600, cursor:clustering?"not-allowed":"pointer" }}>
            {clustering?"⏳ Procesando...":"🗑️ ASIGNAR BATEA"}
          </button>
          <button onClick={onNueva} style={{ background:C.azulS, color:C.azul, border:`1px solid ${C.azul}33`, borderRadius:8, padding:"10px 18px", fontSize:13, fontWeight:600, cursor:"pointer" }}>+ Nueva</button>
        </div>
      </div>
      <div style={{ background:"#F0F7FF", border:"1px solid #BBDEFB", borderRadius:8, padding:"8px 14px", fontSize:12, color:C.azul, marginBottom:16 }}>
        💡 Haz clic en cualquier fila para ver el detalle completo de la solicitud (lo que pide el vecino, contacto, ubicación, etc).
      </div>
      <TabsEtapa valor={tab} onChange={(t)=>{ setTab(t); setFiltro("todos"); }} lista={solicitudes} color={C.azul} />
      <div style={{ display:"flex", gap:12, marginBottom:20 }}>
        <input placeholder="🔍 Buscar por nombre, RUT, dirección o folio (en todas las etapas)..." value={busqueda} onChange={e=>setBusqueda(e.target.value)} style={{ flex:1, padding:"10px 14px", borderRadius:8, border:"1px solid #DDD", fontSize:14, outline:"none" }} />
        <select value={filtro} onChange={e=>setFiltro(e.target.value)} style={{ padding:"10px 14px", borderRadius:8, border:"1px solid #DDD", fontSize:14, background:"#FFF", cursor:"pointer" }}>
          <option value="todos">Todos los estados</option>
          {Object.entries(ESTADOS).map(([k,v])=><option key={k} value={k}>{v.label}</option>)}
        </select>
      </div>
      {loading ? <div style={{ textAlign:"center", padding:40, color:"#888" }}>⏳ Cargando...</div> : (
        <TablaGenerica
          columnas={["Folio","Vecino","Dirección","Coords","Estado","Alerta","Días","Fotos","Acción"]}
          filas={filtradas.map((s,i) => ({
            key:s.id, critica:s.nivel_alerta==="critica"||s.es_emergencia, par:i%2===0,
            onClick:()=>setVerDetalle(s),
            celdas:[
              <span style={{ fontFamily:"monospace", color:C.azul, fontWeight:600, fontSize:12 }}>{s.folio}</span>,
              <span>{s.nombre_vecino}
                {s.es_emergencia&&<span style={{ marginLeft:6 }}><EmergenciaBadge small /></span>}
                {s.tuvo_batea_antes&&<span style={{ marginLeft:6, fontSize:10, background:"#FFF3E0", color:"#E65100", padding:"1px 6px", borderRadius:10 }}>⚠ historial</span>}
                {(!s.latitud || s.rut==="SIN-RUT" || s.direccion==="Sin dirección") && <span style={{ marginLeft:6, fontSize:10, background:"#FFF3E0", color:"#E65100", padding:"1px 6px", borderRadius:10 }}>⚠ incompleto</span>}
              </span>,
              <span style={{ fontSize:12, color:"#666" }}>{s.direccion}</span>,
              <span style={{ fontSize:11, color:"#888", fontFamily:"monospace" }}>{parseFloat(s.latitud||0).toFixed(4)}, {parseFloat(s.longitud||0).toFixed(4)}</span>,
              <Badge estado={s.estado} small />,
              <Badge alerta={s.nivel_alerta} small />,
              <span style={{ fontWeight:700, color:s.dias_pendiente>=20?C.rojo:s.dias_pendiente>=11?C.naranja:C.verde }}>{s.dias_pendiente}d</span>,
              <div style={{ display:"flex", gap:4 }} onClick={e=>e.stopPropagation()}>
                {(s.fotos_antes||[]).slice(0,3).map((url,i)=>(
                  <a key={i} href={url} target="_blank" rel="noreferrer">
                    <img src={url} alt="foto" style={{ width:28,height:28,objectFit:"cover",borderRadius:4,border:"1px solid #DDD" }} />
                  </a>
                ))}
                {!(s.fotos_antes?.length) && <span style={{ fontSize:11, color:"#CCC" }}>Sin fotos</span>}
              </div>,
              <div onClick={e=>e.stopPropagation()}>
                <BotonesAccion
                  id={s.id} endpoint="solicitudes" estado={s.estado} color={C.azul}
                  labelAsignar="🗑️ Solo esta"
                  onAsignar={()=>onAsignarBatea([s.id])}
                  onEditar={()=>setEditando(s)}
                  onRecargar={onRecargar}
                />
              </div>
            ]
          }))}
          total={solicitudes.length}
        />
      )}
      {editando && (
        <ModalEditar tipo="batea" registro={editando}
          onClose={()=>setEditando(null)}
          onGuardar={()=>{ setEditando(null); window.location.reload(); }} />
      )}
      {verDetalle && (
        <ModalDetalleSolicitud solicitud={verDetalle} onClose={()=>setVerDetalle(null)} />
      )}
    </div>
  );
}
// ── MODAL EDITAR REGISTRO (universal para bateas, desmalezados y caminos) ─────
// ── MODAL NUEVA VISITA TÉCNICA ───────────────────────────────────────────────
function ModalVisita({ onClose, onGuardar }) {
  const [form, setForm] = useState({
    nombre_vecino: "", rut: "", telefono: "", direccion: "",
    motivo: "", observaciones: "",
    latitud: "", longitud: "",
    es_emergencia: false
  });
  const [guardando, setGuardando] = useState(false);
  const [errores, setErrores] = useState({});
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  const validar = () => {
    const e = {};
    if (!form.nombre_vecino.trim()) e.nombre_vecino="El nombre del vecino es obligatorio";
    if (!form.direccion.trim()) e.direccion="La dirección es necesaria para ubicar la visita";
    if (!form.motivo.trim()) e.motivo="Indica qué está solicitando el vecino";
    setErrores(e); return Object.keys(e).length===0;
  };
  const handleGuardar = async () => {
    if (!validar()) return;
    setGuardando(true);
    try {
      const lat = form.latitud && !isNaN(parseFloat(form.latitud)) ? parseFloat(form.latitud) : null;
      const lon = form.longitud && !isNaN(parseFloat(form.longitud)) ? parseFloat(form.longitud) : null;
      const res = await fetch(`${API_URL}/api/visitas`, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ nombre_vecino:form.nombre_vecino, rut:form.rut||"SIN-RUT", telefono:form.telefono, direccion:form.direccion, motivo:form.motivo, observaciones:form.observaciones, latitud:lat, longitud:lon, es_emergencia:form.es_emergencia })
      });
      const data = await res.json();
      if (!res.ok) { alert("❌ "+(data.detail||"Error")); setGuardando(false); return; }
      onGuardar(data);
    } catch { alert("❌ Error de conexión"); }
    setGuardando(false);
  };
  return (
    <Modal titulo="🧭 Nueva Visita Técnica" color={C.morado} onClose={onClose}>
      <div style={{ background:"#F3E5F5", border:"1px solid #E1BEE7", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.morado }}>
        💡 Usa esta opción cuando antes de crear una solicitud (batea, desmalezado, arreglo de camino, etc.) se necesita ir primero a inspeccionar en terreno.
      </div>
      <CheckboxEmergencia checked={form.es_emergencia} onChange={v=>set("es_emergencia",v)} />
      <SeccionForm titulo="📋 Datos del Vecino" color={C.morado}>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <Field label="Nombre completo" required error={errores.nombre_vecino}>
            <input style={{...inp, borderColor:errores.nombre_vecino?C.rojo:"#DDD"}} value={form.nombre_vecino} onChange={e=>set("nombre_vecino",e.target.value)} placeholder="Nombre del vecino" />
          </Field>
          <Field label="RUT">
            <input style={inp} value={form.rut} onChange={e=>set("rut",e.target.value)} placeholder="12.345.678-9 (opcional)" />
          </Field>
          <Field label="Teléfono">
            <input style={inp} value={form.telefono} onChange={e=>set("telefono",e.target.value)} placeholder="+56912345678 (opcional)" />
          </Field>
          <Field label="Dirección" required error={errores.direccion}>
            <input style={{...inp, borderColor:errores.direccion?C.rojo:"#DDD"}} value={form.direccion} onChange={e=>set("direccion",e.target.value)} placeholder="Dirección a visitar" />
          </Field>
          <div style={{ gridColumn:"1/-1" }}>
            <Field label="¿Qué está solicitando el vecino?" required error={errores.motivo}>
              <textarea style={{...inp, minHeight:60, resize:"vertical", borderColor:errores.motivo?C.rojo:"#DDD"}} value={form.motivo} onChange={e=>set("motivo",e.target.value)} placeholder="Ej: solicita batea comunitaria, necesita desmalezado, problema en el camino de acceso..." />
            </Field>
          </div>
          <div style={{ gridColumn:"1/-1" }}>
            <Field label="Observaciones">
              <textarea style={{...inp, minHeight:50, resize:"vertical"}} value={form.observaciones} onChange={e=>set("observaciones",e.target.value)} placeholder="Información adicional..." />
            </Field>
          </div>
        </div>
      </SeccionForm>
      <div style={{ background:"#F0F7FF", borderRadius:10, padding:16, border:"1px solid #BBDEFB" }}>
        <h3 style={{ margin:"0 0 8px", fontSize:13, fontWeight:700, color:C.azul }}>📍 Georreferencia <span style={{ fontWeight:400, color:"#888", fontSize:11 }}>(opcional)</span></h3>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <Field label="Latitud">
            <input style={{...inp, fontFamily:"monospace"}} value={form.latitud} onChange={e=>set("latitud",e.target.value)} placeholder="-33.0458 (opcional)" type="number" step="any" />
          </Field>
          <Field label="Longitud">
            <input style={{...inp, fontFamily:"monospace"}} value={form.longitud} onChange={e=>set("longitud",e.target.value)} placeholder="-71.6197 (opcional)" type="number" step="any" />
          </Field>
        </div>
      </div>
      <div style={{ background:"#F3E5F5", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.morado }}>
        📅 Una vez ingresada, agenda la fecha de la visita desde el botón <strong>"Agendar Visita"</strong> en el listado.
      </div>
      <BotonesModal onClose={onClose} onGuardar={handleGuardar} guardando={guardando} subiendo={false} />
    </Modal>
  );
}
// ── MODAL AGENDAR VISITA ──────────────────────────────────────────────────────
function ModalAsignarVisita({ onClose, onConfirmar }) {
  const hoy = new Date().toISOString().split("T")[0];
  const [fechaVisita, setFechaVisita] = useState(hoy);
  const [responsable, setResponsable] = useState("");
  const [guardando, setGuardando] = useState(false);
  const handleConfirmar = async () => {
    setGuardando(true);
    await onConfirmar(fechaVisita, responsable);
    setGuardando(false);
  };
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:3000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div style={{ background:"#FFF", borderRadius:16, width:"100%", maxWidth:460, boxShadow:"0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding:"18px 24px", background:C.morado, borderRadius:"16px 16px 0 0", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <div>
            <h2 style={{ margin:0, color:"#FFF", fontSize:16, fontWeight:700 }}>🧭 Agendar Visita</h2>
            <p style={{ margin:"2px 0 0", color:"rgba(255,255,255,0.8)", fontSize:12 }}>Elige la fecha y quién realizará la inspección</p>
          </div>
          <button onClick={onClose} style={{ background:"rgba(255,255,255,0.2)", border:"none", color:"#FFF", width:32, height:32, borderRadius:"50%", cursor:"pointer", fontSize:18 }}>×</button>
        </div>
        <div style={{ padding:22, display:"flex", flexDirection:"column", gap:16 }}>
          <div>
            <label style={{ fontSize:13, fontWeight:600, color:"#333", display:"block", marginBottom:6 }}>👷 Responsable de la visita</label>
            <input value={responsable} onChange={e=>setResponsable(e.target.value)}
              placeholder="Nombre del inspector o cuadrilla"
              style={{ padding:"10px 14px", borderRadius:8, border:`2px solid ${C.morado}`, fontSize:14, outline:"none", background:"#FFF", width:"100%", boxSizing:"border-box" }} />
          </div>
          <div>
            <label style={{ fontSize:13, fontWeight:600, color:"#333", display:"block", marginBottom:6 }}>📅 Fecha de la visita</label>
            <input type="date" value={fechaVisita}
              onChange={e=>setFechaVisita(e.target.value)}
              style={{ padding:"10px 14px", borderRadius:8, border:`2px solid ${C.morado}`, fontSize:14, outline:"none", color:C.morado, fontWeight:600, cursor:"pointer" }} />
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end" }}>
            <button onClick={onClose} style={{ padding:"9px 22px", borderRadius:8, border:"1px solid #DDD", background:"#FFF", fontSize:13, cursor:"pointer" }}>Cancelar</button>
            <button onClick={handleConfirmar} disabled={guardando} style={{
              padding:"9px 22px", borderRadius:8, border:"none",
              background:guardando?"#888":C.morado, color:"#FFF", fontSize:13, fontWeight:700,
              cursor:guardando?"not-allowed":"pointer"
            }}>
              {guardando ? "⏳ Guardando..." : "✅ Confirmar Fecha"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
// ── VISTA VISITAS TÉCNICAS ────────────────────────────────────────────────────
// ── MODAL DETALLE GENÉRICO (desmalezados, caminos, visitas) ─────────────────
function ModalDetalleGenerico({ tipo, registro, onClose }) {
  const r = registro;
  const cfg = {
    desmalezado: { color:C.verde, emoji:"🌿", titulo:"Desmalezado" },
    camino:      { color:C.naranja, emoji:"🛤️", titulo:"Arreglo de Camino" },
    visita:      { color:C.morado, emoji:"🧭", titulo:"Visita Técnica" },
  }[tipo] || { color:C.azul, emoji:"📄", titulo:"Registro" };
  const tieneCoords = !!(r.latitud && r.longitud);
  const fotosAntes = r.fotos_antes || (r.foto_antes ? [r.foto_antes] : []);
  const fotosDespues = r.fotos_despues || (r.foto_despues ? [r.foto_despues] : []);
  return (
    <Modal titulo={`${cfg.emoji} Detalle — ${r.folio}`} color={r.es_emergencia?C.rojo:cfg.color} onClose={onClose}>
      {r.es_emergencia && <EmergenciaBadge />}
      <div style={{ display:"flex", gap:10, alignItems:"center", flexWrap:"wrap" }}>
        <Badge estado={r.estado} />
        {r.prioridad && <span style={{ fontSize:12, fontWeight:600, color:cfg.color }}>Prioridad: {r.prioridad}</span>}
        {typeof r.dias_pendiente === "number" && <span style={{ fontSize:12, color:"#888" }}>{r.dias_pendiente} días pendiente</span>}
      </div>
      <SeccionForm titulo="📋 Datos del solicitante" color={cfg.color}>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <DetalleFila label="Nombre / Solicitante" valor={r.nombre_solicitante || r.nombre_vecino} />
          {r.rut && <DetalleFila label="RUT" valor={r.rut} />}
          {r.telefono !== undefined && <DetalleFila label="Teléfono / Contacto" valor={r.telefono} />}
          <DetalleFila label="Fecha de solicitud" valor={r.fecha_solicitud} />
          <DetalleFila label="Dirección" valor={r.direccion} ancho />
          <DetalleFila label="Georreferencia" ancho valor={tieneCoords ? `${parseFloat(r.latitud).toFixed(6)}, ${parseFloat(r.longitud).toFixed(6)}` : "Sin coordenadas registradas"} />
          {tieneCoords && (
            <div style={{ gridColumn:"1/-1" }}>
              <a href={`https://www.google.com/maps?q=${r.latitud},${r.longitud}`} target="_blank" rel="noreferrer" style={{ fontSize:12, color:cfg.color, fontWeight:600 }}>📍 Ver ubicación en Google Maps →</a>
            </div>
          )}
        </div>
      </SeccionForm>
      <SeccionForm titulo="📝 Lo que solicita / Detalle" color={C.naranja}>
        <div style={{ fontSize:14, color:"#1A2A3A", whiteSpace:"pre-wrap", lineHeight:1.5 }}>
          {tipo==="camino" ? (r.descripcion_problema || "Sin descripción registrada")
            : tipo==="visita" ? (r.motivo || "Sin motivo registrado")
            : (r.descripcion || "Sin descripción registrada")}
        </div>
        {tipo==="camino" && r.tipo_camino && <div style={{ fontSize:12, color:"#888", marginTop:8 }}>Tipo de vía: {r.tipo_camino}</div>}
        {r.observaciones && (
          <div style={{ fontSize:12, color:"#888", marginTop:8, borderTop:"1px solid #EEE", paddingTop:8 }}>Obs. adicionales: {r.observaciones}</div>
        )}
      </SeccionForm>
      {(r.fecha_inicio || r.fecha_termino || r.fecha_visita || r.responsable) && (
        <SeccionForm titulo="🔧 Asignación / Ejecución" color={cfg.color}>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
            {r.fecha_visita!==undefined ? <DetalleFila label="Fecha de la visita" valor={r.fecha_visita} /> : <>
              <DetalleFila label="Fecha inicio" valor={r.fecha_inicio} />
              <DetalleFila label="Fecha término" valor={r.fecha_termino} />
            </>}
            <DetalleFila label="Responsable" valor={r.responsable} />
            {typeof r.dias_uso === "number" && r.dias_uso>0 && <DetalleFila label="Días de uso/trabajo" valor={`${r.dias_uso} días`} />}
          </div>
        </SeccionForm>
      )}
      {(fotosAntes.length>0 || fotosDespues.length>0) && (
        <SeccionForm titulo="📷 Fotos" color={cfg.color}>
          <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:10 }}>
            {fotosAntes.map((url,i)=>(
              <a key={"a"+i} href={url} target="_blank" rel="noreferrer" style={{ position:"relative" }}>
                <img src={url} alt="antes" style={{ width:"100%", height:100, objectFit:"cover", borderRadius:8, border:"1px solid #DDD" }} />
              </a>
            ))}
            {fotosDespues.map((url,i)=>(
              <a key={"d"+i} href={url} target="_blank" rel="noreferrer" style={{ position:"relative" }}>
                <img src={url} alt="despues" style={{ width:"100%", height:100, objectFit:"cover", borderRadius:8, border:`2px solid ${cfg.color}` }} />
              </a>
            ))}
          </div>
        </SeccionForm>
      )}
      <div style={{ display:"flex", justifyContent:"flex-end" }}>
        <button onClick={onClose} style={{ padding:"10px 24px", borderRadius:8, border:"1px solid #DDD", background:"#FFF", fontSize:14, cursor:"pointer" }}>Cerrar</button>
      </div>
    </Modal>
  );
}
function ViewVisitas({ visitas, onNueva, loading, onRecargar }) {
  const [modalAsignarId, setModalAsignarId] = useState(null);
  const [editando, setEditando] = useState(null);
  const [verDetalle, setVerDetalle] = useState(null);
  const handleAsignar = async (fechaVisita, responsable) => {
    try {
      const res = await fetch(`${API_URL}/api/visitas/${modalAsignarId}/asignar`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ fecha_visita:fechaVisita, responsable })
      });
      const data = await res.json();
      if (res.ok) { alert(`✅ ${data.mensaje}`); setModalAsignarId(null); onRecargar(); }
      else alert("❌ " + (data.detail||"Error"));
    } catch { alert("❌ Error de conexión"); }
  };
  const [tab, setTab] = useState("pendientes");
  const lista = visitas.filter(v => grupoEstado(v.estado)===tab);
  const fechaArchivo = new Date().toLocaleDateString("es-CL").replace(/\//g,"-");
  const columnasExport = ["Folio","Nombre","Contacto","Dirección","Georreferencia","Lo Solicitado","Estado"];
  const filasExport = () => lista.map(v => [
    v.folio, v.nombre_vecino, v.telefono||"—", v.direccion,
    (v.latitud&&v.longitud) ? `${parseFloat(v.latitud).toFixed(6)}, ${parseFloat(v.longitud).toFixed(6)}` : "Sin coordenadas",
    v.motivo || "—", ESTADOS[v.estado]?.label || v.estado
  ]);
  return (
    <div style={{ padding:28 }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:24 }}>
        <h1 style={{ margin:0, fontSize:22, fontWeight:700, color:"#1A2A3A" }}>🧭 Visitas Técnicas</h1>
        <div style={{ display:"flex", gap:10 }}>
          <button onClick={()=>exportarListaExcel(filasExport(), columnasExport, `Visitas_Tecnicas_${fechaArchivo}.csv`)} style={{ background:"#E8F5E9", color:C.verde, border:`1px solid ${C.verde}33`, borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>📊 Excel</button>
          <button onClick={()=>exportarListaPDF(filasExport(), columnasExport, "Visitas Técnicas — Listado", `Visitas_Tecnicas_${fechaArchivo}.pdf`)} style={{ background:"#FFEBEE", color:C.rojo, border:`1px solid ${C.rojo}33`, borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>📄 PDF</button>
          <button onClick={onNueva} style={{ background:C.morado, color:"#FFF", border:"none", borderRadius:8, padding:"10px 18px", fontSize:13, fontWeight:600, cursor:"pointer" }}>+ Nueva Visita</button>
        </div>
      </div>
      <div style={{ background:"#F3E5F5", border:"1px solid #E1BEE7", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.morado, marginBottom:18 }}>
        💡 Registra aquí las solicitudes que requieren una inspección en terreno antes de crear la solicitud definitiva de batea, desmalezado o arreglo de camino. Haz clic en una fila para ver el detalle completo.
      </div>
      <TabsEtapa valor={tab} onChange={setTab} lista={visitas} color={C.morado} />
      {loading ? <div style={{ textAlign:"center", padding:40, color:"#888" }}>⏳ Cargando...</div> : (
        <TablaGenerica
          columnas={["Folio","Vecino","Dirección","Motivo","F. Solicitud","F. Visita","Responsable","Estado","Acción"]}
          filas={lista.map((v,i) => ({
            key:v.id, critica:!!v.es_emergencia, par:i%2===0,
            onClick:()=>setVerDetalle(v),
            celdas:[
              <span style={{ fontFamily:"monospace", color:C.morado, fontWeight:600, fontSize:12 }}>{v.folio}</span>,
              <span style={{ fontSize:12 }}>{v.nombre_vecino}
                {v.es_emergencia&&<span style={{ marginLeft:6 }}><EmergenciaBadge small /></span>}
              </span>,
              <span style={{ fontSize:12, color:"#666" }}>{v.direccion}</span>,
              <span style={{ fontSize:12, color:"#555", maxWidth:220, display:"inline-block" }}>{v.motivo}</span>,
              <span style={{ fontSize:12, color:"#666" }}>{v.fecha_solicitud}</span>,
              <span style={{ fontSize:12, color:C.morado, fontWeight:600 }}>{v.fecha_visita||"—"}</span>,
              <span style={{ fontSize:12, color:"#555" }}>{v.responsable||"—"}</span>,
              <Badge estado={v.estado} small />,
              <div onClick={e=>e.stopPropagation()}>
                <BotonesAccion
                  id={v.id} endpoint="visitas" estado={v.estado} color={C.morado}
                  labelAsignar="🧭 Agendar Visita"
                  onAsignar={()=>setModalAsignarId(v.id)}
                  onEditar={()=>setEditando(v)}
                  onRecargar={onRecargar}
                />
              </div>
            ]
          }))}
          total={visitas.length}
        />
      )}
      {modalAsignarId && (
        <ModalAsignarVisita onClose={()=>setModalAsignarId(null)} onConfirmar={handleAsignar} />
      )}
      {editando && (
        <ModalEditar tipo="visita" registro={editando}
          onClose={()=>setEditando(null)}
          onGuardar={()=>{ setEditando(null); onRecargar(); }} />
      )}
      {verDetalle && (
        <ModalDetalleGenerico tipo="visita" registro={verDetalle} onClose={()=>setVerDetalle(null)} />
      )}
    </div>
  );
}
function ModalEditar({ tipo, registro, onClose, onGuardar }) {
  const [form, setForm] = useState({ ...registro });
  const [fotosAntes, setFotosAntes] = useState(registro.fotos_antes || []);
  const [guardando, setGuardando] = useState(false);
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  const endpointMap = { batea:"solicitudes", desmalezado:"desmalezados", camino:"caminos", visita:"visitas" };
  const colorMap = { batea:C.azul, desmalezado:C.verde, camino:C.naranja, visita:C.morado };
  const tituloMap = { batea:"✏️ Editar Solicitud de Batea", desmalezado:"✏️ Editar Desmalezado", camino:"✏️ Editar Arreglo de Camino", visita:"✏️ Editar Visita Técnica" };
  const color = colorMap[tipo] || C.azul;
  const handleGuardar = async () => {
    setGuardando(true);
    try {
      const endpoint = endpointMap[tipo];
      const body = tipo === "batea"
        ? { nombre_vecino:form.nombre_vecino, rut:form.rut, direccion:form.direccion, telefono:form.telefono, latitud:parseFloat(form.latitud)||0, longitud:parseFloat(form.longitud)||0, observaciones:form.observaciones, fotos_antes:fotosAntes, es_emergencia:!!form.es_emergencia }
        : tipo === "desmalezado"
        ? { nombre_solicitante:form.nombre_solicitante, rut:form.rut, telefono:form.telefono, es_recordatorio:form.es_recordatorio, direccion:form.direccion, descripcion:form.descripcion, latitud:parseFloat(form.latitud)||0, longitud:parseFloat(form.longitud)||0, fotos_antes:fotosAntes, es_emergencia:!!form.es_emergencia }
        : tipo === "camino"
        ? { nombre_solicitante:form.nombre_solicitante, rut:form.rut, telefono:form.telefono, es_recordatorio:form.es_recordatorio, direccion:form.direccion, tipo_camino:form.tipo_camino, descripcion_problema:form.descripcion_problema, prioridad:form.es_emergencia?"urgente":form.prioridad, latitud:parseFloat(form.latitud)||0, longitud:parseFloat(form.longitud)||0, fotos_antes:fotosAntes, es_emergencia:!!form.es_emergencia }
        : { nombre_vecino:form.nombre_vecino, rut:form.rut, telefono:form.telefono, direccion:form.direccion, motivo:form.motivo, observaciones:form.observaciones, latitud:parseFloat(form.latitud)||0, longitud:parseFloat(form.longitud)||0, es_emergencia:!!form.es_emergencia };
      const res = await fetch(`${API_URL}/api/${endpoint}/${registro.id}/editar`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (res.ok) { alert("✅ Registro actualizado correctamente"); onGuardar(); }
      else alert("❌ " + (data.detail||"Error al guardar"));
    } catch { alert("❌ Error de conexión"); }
    setGuardando(false);
  };
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:3000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div style={{ background:"#FFF", borderRadius:16, width:"100%", maxWidth:620, maxHeight:"92vh", overflowY:"auto", boxShadow:"0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding:"18px 24px", background:color, borderRadius:"16px 16px 0 0", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <div>
            <h2 style={{ margin:0, color:"#FFF", fontSize:16, fontWeight:700 }}>{tituloMap[tipo]}</h2>
            <p style={{ margin:"2px 0 0", color:"rgba(255,255,255,0.8)", fontSize:12 }}>Folio: {registro.folio} — Modifica solo los campos que necesitas corregir</p>
          </div>
          <button onClick={onClose} style={{ background:"rgba(255,255,255,0.2)", border:"none", color:"#FFF", width:32, height:32, borderRadius:"50%", cursor:"pointer", fontSize:18 }}>×</button>
        </div>
        <div style={{ padding:22, display:"flex", flexDirection:"column", gap:14 }}>
          <CheckboxEmergencia checked={!!form.es_emergencia} onChange={v=>set("es_emergencia",v)} />
          {/* Campos específicos por tipo */}
          {tipo === "batea" && (
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
              <Field label="Nombre vecino" required>
                <input style={inp} value={form.nombre_vecino||""} onChange={e=>set("nombre_vecino",e.target.value)} placeholder="Nombre completo" />
              </Field>
              <Field label="RUT">
                <input style={inp} value={form.rut||""} onChange={e=>set("rut",e.target.value)} placeholder="12.345.678-9" />
              </Field>
              <Field label="Dirección" required>
                <input style={inp} value={form.direccion||""} onChange={e=>set("direccion",e.target.value)} placeholder="Dirección completa" />
              </Field>
              <Field label="Teléfono">
                <input style={inp} value={form.telefono||""} onChange={e=>set("telefono",e.target.value)} placeholder="+56912345678" />
              </Field>
              <Field label="Latitud">
                <input style={{...inp, fontFamily:"monospace"}} type="number" step="any" value={form.latitud||""} onChange={e=>set("latitud",e.target.value)} />
              </Field>
              <Field label="Longitud">
                <input style={{...inp, fontFamily:"monospace"}} type="number" step="any" value={form.longitud||""} onChange={e=>set("longitud",e.target.value)} />
              </Field>
              <div style={{ gridColumn:"1/-1" }}>
                <Field label="Observaciones">
                  <textarea style={{...inp, minHeight:60, resize:"vertical"}} value={form.observaciones||""} onChange={e=>set("observaciones",e.target.value)} />
                </Field>
              </div>
            </div>
          )}
          {tipo === "desmalezado" && (
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
              <Field label="Nombre / Referencia">
                <input style={inp} value={form.nombre_solicitante||""} onChange={e=>set("nombre_solicitante",e.target.value)} placeholder="Nombre o referencia" />
              </Field>
              <Field label="RUT">
                <input style={inp} value={form.rut||""} onChange={e=>set("rut",e.target.value)} placeholder="12.345.678-9" />
              </Field>
              <Field label="Teléfono">
                <input style={inp} value={form.telefono||""} onChange={e=>set("telefono",e.target.value)} placeholder="+56912345678" />
              </Field>
              <Field label="Tipo">
                <div style={{ display:"flex", alignItems:"center", gap:8, padding:"10px 0" }}>
                  <input type="checkbox" checked={form.es_recordatorio||false} onChange={e=>set("es_recordatorio",e.target.checked)} />
                  <span style={{ fontSize:14 }}>Recordatorio interno</span>
                </div>
              </Field>
              <Field label="Dirección" required>
                <input style={inp} value={form.direccion||""} onChange={e=>set("direccion",e.target.value)} />
              </Field>
              <Field label="Descripción">
                <input style={inp} value={form.descripcion||""} onChange={e=>set("descripcion",e.target.value)} />
              </Field>
              <Field label="Latitud">
                <input style={{...inp, fontFamily:"monospace"}} type="number" step="any" value={form.latitud||""} onChange={e=>set("latitud",e.target.value)} />
              </Field>
              <Field label="Longitud">
                <input style={{...inp, fontFamily:"monospace"}} type="number" step="any" value={form.longitud||""} onChange={e=>set("longitud",e.target.value)} />
              </Field>
            </div>
          )}
          {tipo === "camino" && (
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
              <Field label="Nombre / Referencia">
                <input style={inp} value={form.nombre_solicitante||""} onChange={e=>set("nombre_solicitante",e.target.value)} />
              </Field>
              <Field label="RUT">
                <input style={inp} value={form.rut||""} onChange={e=>set("rut",e.target.value)} placeholder="12.345.678-9" />
              </Field>
              <Field label="Teléfono">
                <input style={inp} value={form.telefono||""} onChange={e=>set("telefono",e.target.value)} placeholder="+56912345678" />
              </Field>
              <Field label="Prioridad">
                <select style={inp} value={form.prioridad||"normal"} onChange={e=>set("prioridad",e.target.value)} disabled={!!form.es_emergencia}>
                  <option value="normal">Normal</option>
                  <option value="alta">Alta</option>
                  <option value="urgente">Urgente</option>
                </select>
              </Field>
              <Field label="Dirección" required>
                <input style={inp} value={form.direccion||""} onChange={e=>set("direccion",e.target.value)} />
              </Field>
              <Field label="Tipo de vía">
                <select style={inp} value={form.tipo_camino||"camino"} onChange={e=>set("tipo_camino",e.target.value)}>
                  <option value="camino">Camino</option>
                  <option value="pasaje">Pasaje</option>
                  <option value="escalera">Escalera</option>
                  <option value="calle">Calle</option>
                  <option value="acceso">Acceso vehicular</option>
                </select>
              </Field>
              <Field label="Descripción del problema">
                <input style={inp} value={form.descripcion_problema||""} onChange={e=>set("descripcion_problema",e.target.value)} />
              </Field>
              <Field label="Tipo de registro">
                <div style={{ display:"flex", alignItems:"center", gap:8, padding:"10px 0" }}>
                  <input type="checkbox" checked={form.es_recordatorio||false} onChange={e=>set("es_recordatorio",e.target.checked)} />
                  <span style={{ fontSize:14 }}>Recordatorio interno</span>
                </div>
              </Field>
              <Field label="Latitud">
                <input style={{...inp, fontFamily:"monospace"}} type="number" step="any" value={form.latitud||""} onChange={e=>set("latitud",e.target.value)} />
              </Field>
              <Field label="Longitud">
                <input style={{...inp, fontFamily:"monospace"}} type="number" step="any" value={form.longitud||""} onChange={e=>set("longitud",e.target.value)} />
              </Field>
            </div>
          )}
          {tipo === "visita" && (
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
              <Field label="Nombre vecino" required>
                <input style={inp} value={form.nombre_vecino||""} onChange={e=>set("nombre_vecino",e.target.value)} placeholder="Nombre completo" />
              </Field>
              <Field label="RUT">
                <input style={inp} value={form.rut||""} onChange={e=>set("rut",e.target.value)} placeholder="12.345.678-9" />
              </Field>
              <Field label="Dirección" required>
                <input style={inp} value={form.direccion||""} onChange={e=>set("direccion",e.target.value)} placeholder="Dirección completa" />
              </Field>
              <Field label="Teléfono">
                <input style={inp} value={form.telefono||""} onChange={e=>set("telefono",e.target.value)} placeholder="+56912345678" />
              </Field>
              <Field label="Latitud">
                <input style={{...inp, fontFamily:"monospace"}} type="number" step="any" value={form.latitud||""} onChange={e=>set("latitud",e.target.value)} />
              </Field>
              <Field label="Longitud">
                <input style={{...inp, fontFamily:"monospace"}} type="number" step="any" value={form.longitud||""} onChange={e=>set("longitud",e.target.value)} />
              </Field>
              <div style={{ gridColumn:"1/-1" }}>
                <Field label="¿Qué está solicitando el vecino?">
                  <textarea style={{...inp, minHeight:60, resize:"vertical"}} value={form.motivo||""} onChange={e=>set("motivo",e.target.value)} />
                </Field>
              </div>
              <div style={{ gridColumn:"1/-1" }}>
                <Field label="Observaciones">
                  <textarea style={{...inp, minHeight:50, resize:"vertical"}} value={form.observaciones||""} onChange={e=>set("observaciones",e.target.value)} />
                </Field>
              </div>
            </div>
          )}
          {/* Fotos ANTES — editables y se pueden agregar después (no aplica a Visitas) */}
          {tipo !== "visita" && (
            <div style={{ background:"#F8FAFE", borderRadius:10, padding:14, border:"1px solid #E3F2FD" }}>
              <div style={{ fontSize:13, fontWeight:700, color:color, marginBottom:10 }}>📷 Fotos ANTES — puedes agregar o eliminar</div>
              <MultiFotoUploader label="" fotos={fotosAntes} setFotos={setFotosAntes} />
            </div>
          )}
          {/* Info */}
          <div style={{ background:"#FFF3E0", border:"1px solid #FFE0B2", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.naranja }}>
            ⚠️ Solo se actualizarán los campos que modifiques. El estado, folio y fecha de solicitud no cambian.
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end" }}>
            <button onClick={onClose} style={{ padding:"9px 22px", borderRadius:8, border:"1px solid #DDD", background:"#FFF", fontSize:13, cursor:"pointer" }}>Cancelar</button>
            <button onClick={handleGuardar} disabled={guardando} style={{
              padding:"9px 22px", borderRadius:8, border:"none",
              background:guardando?"#888":color, color:"#FFF", fontSize:13, fontWeight:700, cursor:guardando?"not-allowed":"pointer"
            }}>
              {guardando ? "⏳ Guardando..." : "✅ Guardar Cambios"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
// ── MODAL ASIGNAR DESMALEZADO / CAMINO ───────────────────────────────────────
function ModalAsignarServicio({ titulo, color, onClose, onConfirmar }) {
  const hoy = new Date().toISOString().split("T")[0];
  const [fechaInicio, setFechaInicio] = useState(hoy);
  const [diasUso, setDiasUso] = useState(3);
  const [responsable, setResponsable] = useState("");
  const opciones = [1, 2, 3, 5, 7, 10, 14, 21, 30];
  const calcFechaTermino = () => {
    const d = new Date(fechaInicio);
    d.setDate(d.getDate() + diasUso);
    return d.toLocaleDateString("es-CL");
  };
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:3000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div style={{ background:"#FFF", borderRadius:16, width:"100%", maxWidth:500, boxShadow:"0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding:"18px 24px", background:color, borderRadius:"16px 16px 0 0", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <div>
            <h2 style={{ margin:0, color:"#FFF", fontSize:16, fontWeight:700 }}>{titulo}</h2>
            <p style={{ margin:"2px 0 0", color:"rgba(255,255,255,0.8)", fontSize:12 }}>Configure fecha y días de ejecución</p>
          </div>
          <button onClick={onClose} style={{ background:"rgba(255,255,255,0.2)", border:"none", color:"#FFF", width:32, height:32, borderRadius:"50%", cursor:"pointer", fontSize:18 }}>×</button>
        </div>
        <div style={{ padding:22, display:"flex", flexDirection:"column", gap:16 }}>
          {/* Responsable */}
          <div>
            <label style={{ fontSize:13, fontWeight:600, color:"#333", display:"block", marginBottom:6 }}>👷 Responsable / Cuadrilla</label>
            <input value={responsable} onChange={e=>setResponsable(e.target.value)}
              placeholder="Nombre del responsable o cuadrilla asignada"
              style={{ ...{padding:"10px 14px", borderRadius:8, border:`2px solid ${color}`, fontSize:14, outline:"none", background:"#FFF", width:"100%", boxSizing:"border-box"} }} />
          </div>
          {/* Fecha inicio */}
          <div>
            <label style={{ fontSize:13, fontWeight:600, color:"#333", display:"block", marginBottom:6 }}>📅 Fecha de inicio</label>
            <div style={{ display:"flex", alignItems:"center", gap:12 }}>
              <input type="date" value={fechaInicio}
                onChange={e=>setFechaInicio(e.target.value)}
                style={{ padding:"10px 14px", borderRadius:8, border:`2px solid ${color}`, fontSize:14, outline:"none", color, fontWeight:600, cursor:"pointer" }} />
              <span style={{ fontSize:12, color:"#666" }}>
                {fechaInicio===hoy ? "📌 Hoy" : `📌 Programado ${new Date(fechaInicio).toLocaleDateString("es-CL")}`}
              </span>
            </div>
          </div>
          {/* Días */}
          <div style={{ background:"#F8FAFE", borderRadius:10, padding:14 }}>
            <label style={{ fontSize:13, fontWeight:600, color:"#333", display:"block", marginBottom:10 }}>⏱ Días de ejecución</label>
            <div style={{ display:"flex", flexWrap:"wrap", gap:7, marginBottom:12 }}>
              {opciones.map(d => (
                <button key={d} onClick={()=>setDiasUso(d)} style={{
                  padding:"7px 13px", borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer",
                  background:diasUso===d?color:"#FFF", color:diasUso===d?"#FFF":"#555",
                  border:diasUso===d?`2px solid ${color}`:"1px solid #DDD"
                }}>{d}d</button>
              ))}
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              <span style={{ fontSize:13, color:"#555" }}>Manual:</span>
              <input type="number" min={1} max={365} value={diasUso}
                onChange={e=>setDiasUso(Math.max(1,Math.min(365,parseInt(e.target.value)||1)))}
                style={{ width:70, padding:"7px 10px", borderRadius:8, border:`2px solid ${color}`, fontSize:14, textAlign:"center", outline:"none", fontWeight:600, color }} />
              <span style={{ fontSize:13, color:"#555" }}>días</span>
            </div>
          </div>
          {/* Resumen */}
          <div style={{ background:"#F0FFF4", border:"1px solid #C8E6C9", borderRadius:10, padding:"12px 16px" }}>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8, textAlign:"center" }}>
              <div style={{ background:"#FFF", borderRadius:8, padding:"8px" }}>
                <div style={{ fontSize:11, color:"#888" }}>INICIO</div>
                <div style={{ fontSize:13, fontWeight:700, color:C.azul }}>{new Date(fechaInicio).toLocaleDateString("es-CL")}</div>
              </div>
              <div style={{ background:"#FFF", borderRadius:8, padding:"8px" }}>
                <div style={{ fontSize:11, color:"#888" }}>DURACIÓN</div>
                <div style={{ fontSize:13, fontWeight:700, color:C.naranja }}>{diasUso} días</div>
              </div>
              <div style={{ background:"#FFF", borderRadius:8, padding:"8px" }}>
                <div style={{ fontSize:11, color:"#888" }}>TÉRMINO</div>
                <div style={{ fontSize:13, fontWeight:700, color:C.rojo }}>{calcFechaTermino()}</div>
              </div>
            </div>
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end" }}>
            <button onClick={onClose} style={{ padding:"9px 22px", borderRadius:8, border:"1px solid #DDD", background:"#FFF", fontSize:13, cursor:"pointer" }}>Cancelar</button>
            <button onClick={()=>onConfirmar(fechaInicio, diasUso, responsable)} style={{
              padding:"9px 22px", borderRadius:8, border:"none",
              background:color, color:"#FFF", fontSize:13, fontWeight:700, cursor:"pointer"
            }}>✅ Confirmar Asignación</button>
          </div>
        </div>
      </div>
    </div>
  );
}
// ── MODAL CIERRE CON FOTO DESPUÉS ────────────────────────────────────────────
function ModalCierre({ titulo, color, onClose, onConfirmar }) {
  const [fotosDespues, setFotosDespues] = useState([]);
  const [observaciones, setObservaciones] = useState("");
  const [guardando, setGuardando] = useState(false);
  const handleConfirmar = async () => {
    setGuardando(true);
    await onConfirmar(fotosDespues, observaciones);
    setGuardando(false);
  };
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:3000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div style={{ background:"#FFF", borderRadius:16, width:"100%", maxWidth:500, boxShadow:"0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding:"18px 24px", background:color, borderRadius:"16px 16px 0 0", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <div>
            <h2 style={{ margin:0, color:"#FFF", fontSize:16, fontWeight:700 }}>{titulo}</h2>
            <p style={{ margin:"2px 0 0", color:"rgba(255,255,255,0.8)", fontSize:12 }}>Sube hasta 5 fotos del resultado final</p>
          </div>
          <button onClick={onClose} style={{ background:"rgba(255,255,255,0.2)", border:"none", color:"#FFF", width:32, height:32, borderRadius:"50%", cursor:"pointer", fontSize:18 }}>×</button>
        </div>
        <div style={{ padding:22, display:"flex", flexDirection:"column", gap:16 }}>
          <MultiFotoUploader
            label="📷 Fotos DESPUÉS del trabajo — máx 5"
            fotos={fotosDespues}
            setFotos={setFotosDespues}
          />
          <div>
            <label style={{ fontSize:13, fontWeight:600, color:"#333", display:"block", marginBottom:6 }}>📝 Observaciones del cierre</label>
            <textarea value={observaciones} onChange={e=>setObservaciones(e.target.value)}
              placeholder="Descripción del trabajo realizado, materiales usados, novedades..."
              style={{ padding:"10px 14px", borderRadius:8, border:"1px solid #DDD", fontSize:13, outline:"none", background:"#FFF", width:"100%", boxSizing:"border-box", minHeight:80, resize:"vertical" }} />
          </div>
          <div style={{ background:"#E8F5E9", border:"1px solid #C8E6C9", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.verde }}>
            ✅ Al cerrar, el estado cambiará a <strong>"completado"</strong> y las fotos quedarán guardadas para el informe final con ANTES y DESPUÉS.
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end" }}>
            <button onClick={onClose} style={{ padding:"9px 22px", borderRadius:8, border:"1px solid #DDD", background:"#FFF", fontSize:13, cursor:"pointer" }}>Cancelar</button>
            <button onClick={handleConfirmar} disabled={guardando} style={{
              padding:"9px 22px", borderRadius:8, border:"none",
              background:guardando?"#888":C.verde, color:"#FFF", fontSize:13, fontWeight:700,
              cursor:guardando?"not-allowed":"pointer"
            }}>
              {guardando ? "⏳ Cerrando..." : "✅ Cerrar Operativo"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
function ViewDesmalezados({ desmalezados, onNuevo, loading, onRecargar }) {
  const [modalAsignarId, setModalAsignarId] = useState(null);
  const [modalCerrarId, setModalCerrarId] = useState(null);
  const [editando, setEditando] = useState(null);
  const [verDetalle, setVerDetalle] = useState(null);
  const [tab, setTab] = useState("pendientes");
  const lista = desmalezados.filter(d => grupoEstado(d.estado)===tab);
  const fechaArchivo = new Date().toLocaleDateString("es-CL").replace(/\//g,"-");
  const columnasExport = ["Folio","Nombre","Contacto","Dirección","Georreferencia","Lo Solicitado","Estado"];
  const filasExport = () => lista.map(d => [
    d.folio, d.nombre_solicitante, d.telefono||"—", d.direccion,
    (d.latitud&&d.longitud) ? `${parseFloat(d.latitud).toFixed(6)}, ${parseFloat(d.longitud).toFixed(6)}` : "Sin coordenadas",
    d.descripcion || d.observaciones || "—", ESTADOS[d.estado]?.label || d.estado
  ]);
  const handleAsignar = async (fechaInicio, diasUso, responsable) => {
    try {
      const res = await fetch(`${API_URL}/api/desmalezados/${modalAsignarId}/asignar`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ fecha_inicio:fechaInicio, dias_uso:diasUso, responsable })
      });
      const data = await res.json();
      if (res.ok) { alert(`✅ ${data.mensaje}`); setModalAsignarId(null); onRecargar(); }
      else alert("❌ " + (data.detail||"Error"));
    } catch { alert("❌ Error de conexión"); }
  };
  const handleCerrar = async (fotos_despues, observaciones) => {
    try {
      const res = await fetch(`${API_URL}/api/desmalezados/${modalCerrarId}/cerrar`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ fotos_despues, observaciones_cierre:observaciones })
      });
      const data = await res.json();
      if (res.ok) { alert("✅ Desmalezado cerrado exitosamente"); setModalCerrarId(null); onRecargar(); }
      else alert("❌ " + (data.detail||"Error"));
    } catch { alert("❌ Error de conexión"); }
  };
  return (
    <div style={{ padding:28 }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:24 }}>
        <h1 style={{ margin:0, fontSize:22, fontWeight:700, color:"#1A2A3A" }}>🌿 Desmalezados</h1>
        <div style={{ display:"flex", gap:10 }}>
          <button onClick={()=>exportarListaExcel(filasExport(), columnasExport, `Desmalezados_${fechaArchivo}.csv`)} style={{ background:"#E8F5E9", color:C.verde, border:`1px solid ${C.verde}33`, borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>📊 Excel</button>
          <button onClick={()=>exportarListaPDF(filasExport(), columnasExport, "Desmalezados — Listado", `Desmalezados_${fechaArchivo}.pdf`)} style={{ background:"#FFEBEE", color:C.rojo, border:`1px solid ${C.rojo}33`, borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>📄 PDF</button>
          <button onClick={onNuevo} style={{ background:C.verde, color:"#FFF", border:"none", borderRadius:8, padding:"10px 18px", fontSize:13, fontWeight:600, cursor:"pointer" }}>+ Nuevo Desmalezado</button>
        </div>
      </div>
      <div style={{ background:"#E8F5E9", border:"1px solid #C8E6C9", borderRadius:8, padding:"8px 14px", fontSize:12, color:C.verde, marginBottom:16 }}>
        💡 Haz clic en cualquier fila para ver el detalle completo.
      </div>
      <TabsEtapa valor={tab} onChange={setTab} lista={desmalezados} color={C.verde} />
      {loading ? <div style={{ textAlign:"center", padding:40, color:"#888" }}>⏳ Cargando...</div> : (
        <TablaGenerica
          columnas={["Folio","Solicitante","Dirección","Estado","Inicio","Término","Días","Responsable","Fotos","Acción"]}
          filas={lista.map((d,i) => ({
            key:d.id, critica:!!d.es_emergencia, par:i%2===0,
            onClick:()=>setVerDetalle(d),
            celdas:[
              <span style={{ fontFamily:"monospace", color:C.verde, fontWeight:600, fontSize:12 }}>{d.folio}</span>,
              <span style={{ fontSize:12 }}>{d.nombre_solicitante}
                {d.es_emergencia&&<span style={{ marginLeft:6 }}><EmergenciaBadge small /></span>}
                {d.es_recordatorio&&<span style={{ marginLeft:4, fontSize:10, background:"#E8F5E9", color:C.verde, padding:"1px 5px", borderRadius:8 }}>📝</span>}
              </span>,
              <span style={{ fontSize:12, color:"#666" }}>{d.direccion}</span>,
              <Badge estado={d.estado} small />,
              <span style={{ fontSize:12, color:C.azul, fontWeight:600 }}>{d.fecha_inicio||"—"}</span>,
              <span style={{ fontSize:12, color:C.rojo, fontWeight:600 }}>{d.fecha_termino||"—"}</span>,
              <span style={{ fontWeight:700, color:d.dias_uso>0?C.verde:"#888" }}>{d.dias_uso>0?`${d.dias_uso}d`:"—"}</span>,
              <span style={{ fontSize:12, color:"#555" }}>{d.responsable||"—"}</span>,
              <div style={{ display:"flex", gap:4 }} onClick={e=>e.stopPropagation()}>
                {d.foto_antes?<a href={d.foto_antes} target="_blank" rel="noreferrer"><img src={d.foto_antes} alt="antes" style={{ width:30,height:30,objectFit:"cover",borderRadius:4,border:"1px solid #DDD" }} /></a>:<span style={{ fontSize:10, color:"#CCC" }}>—</span>}
                {d.foto_despues?<a href={d.foto_despues} target="_blank" rel="noreferrer"><img src={d.foto_despues} alt="dsp" style={{ width:30,height:30,objectFit:"cover",borderRadius:4,border:`2px solid ${C.verde}` }} /></a>:<span style={{ fontSize:10, color:"#CCC" }}>—</span>}
              </div>,
              <div onClick={e=>e.stopPropagation()}>
                <BotonesAccion
                  id={d.id} endpoint="desmalezados" estado={d.estado} color={C.verde}
                  labelAsignar="🌿 Asignar"
                  onAsignar={()=>setModalAsignarId(d.id)}
                  onEditar={()=>setEditando(d)}
                  onRecargar={onRecargar}
                />
              </div>
            ]
          }))}
          total={desmalezados.length}
        />
      )}
      {modalAsignarId && (
        <ModalAsignarServicio titulo="🌿 Asignar Desmalezado" color={C.verde}
          onClose={()=>setModalAsignarId(null)} onConfirmar={handleAsignar} />
      )}
      {modalCerrarId && (
        <ModalCierre titulo="🌿 Cerrar Desmalezado" color={C.verde}
          onClose={()=>setModalCerrarId(null)} onConfirmar={handleCerrar} />
      )}
      {editando && (
        <ModalEditar tipo="desmalezado" registro={editando}
          onClose={()=>setEditando(null)}
          onGuardar={()=>{ setEditando(null); onRecargar(); }} />
      )}
      {verDetalle && (
        <ModalDetalleGenerico tipo="desmalezado" registro={verDetalle} onClose={()=>setVerDetalle(null)} />
      )}
    </div>
  );
}
function ViewCaminos({ caminos, onNuevo, loading, onRecargar }) {
  const pc = { urgente:C.rojo, alta:C.naranja, normal:C.verde };
  const [modalAsignarId, setModalAsignarId] = useState(null);
  const [modalCerrarId, setModalCerrarId] = useState(null);
  const [editando, setEditando] = useState(null);
  const [verDetalle, setVerDetalle] = useState(null);
  const [tab, setTab] = useState("pendientes");
  const lista = caminos.filter(c => grupoEstado(c.estado)===tab);
  const fechaArchivo = new Date().toLocaleDateString("es-CL").replace(/\//g,"-");
  const columnasExport = ["Folio","Nombre","Contacto","Dirección","Georreferencia","Lo Solicitado","Estado"];
  const filasExport = () => lista.map(c => [
    c.folio, c.nombre_solicitante, c.telefono||"—", c.direccion,
    (c.latitud&&c.longitud) ? `${parseFloat(c.latitud).toFixed(6)}, ${parseFloat(c.longitud).toFixed(6)}` : "Sin coordenadas",
    c.descripcion_problema || "—", ESTADOS[c.estado]?.label || c.estado
  ]);
  const handleAsignar = async (fechaInicio, diasUso, responsable) => {
    try {
      const res = await fetch(`${API_URL}/api/caminos/${modalAsignarId}/asignar`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ fecha_inicio:fechaInicio, dias_uso:diasUso, responsable })
      });
      const data = await res.json();
      if (res.ok) { alert(`✅ ${data.mensaje}`); setModalAsignarId(null); onRecargar(); }
      else alert("❌ " + (data.detail||"Error"));
    } catch { alert("❌ Error de conexión"); }
  };
  const handleCerrar = async (fotos_despues, observaciones) => {
    try {
      const res = await fetch(`${API_URL}/api/caminos/${modalCerrarId}/cerrar`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ fotos_despues, observaciones_cierre:observaciones })
      });
      const data = await res.json();
      if (res.ok) { alert("✅ Arreglo de camino cerrado exitosamente"); setModalCerrarId(null); onRecargar(); }
      else alert("❌ " + (data.detail||"Error"));
    } catch { alert("❌ Error de conexión"); }
  };
  return (
    <div style={{ padding:28 }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:24 }}>
        <h1 style={{ margin:0, fontSize:22, fontWeight:700, color:"#1A2A3A" }}>🛤️ Arreglo de Caminos</h1>
        <div style={{ display:"flex", gap:10 }}>
          <button onClick={()=>exportarListaExcel(filasExport(), columnasExport, `Arreglo_Caminos_${fechaArchivo}.csv`)} style={{ background:"#E8F5E9", color:C.verde, border:`1px solid ${C.verde}33`, borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>📊 Excel</button>
          <button onClick={()=>exportarListaPDF(filasExport(), columnasExport, "Arreglo de Caminos — Listado", `Arreglo_Caminos_${fechaArchivo}.pdf`)} style={{ background:"#FFEBEE", color:C.rojo, border:`1px solid ${C.rojo}33`, borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>📄 PDF</button>
          <button onClick={onNuevo} style={{ background:C.naranja, color:"#FFF", border:"none", borderRadius:8, padding:"10px 18px", fontSize:13, fontWeight:600, cursor:"pointer" }}>+ Nuevo Camino</button>
        </div>
      </div>
      <div style={{ background:"#FFF3E0", border:"1px solid #FFE0B2", borderRadius:8, padding:"8px 14px", fontSize:12, color:C.naranja, marginBottom:16 }}>
        💡 Haz clic en cualquier fila para ver el detalle completo.
      </div>
      <TabsEtapa valor={tab} onChange={setTab} lista={caminos} color={C.naranja} />
      {loading ? <div style={{ textAlign:"center", padding:40, color:"#888" }}>⏳ Cargando...</div> : (
        <TablaGenerica
          columnas={["Folio","Solicitante","Dirección","Tipo","Prioridad","Estado","Inicio","Término","Responsable","Fotos","Acción"]}
          filas={lista.map((c,i) => ({
            key:c.id, critica:c.prioridad==="urgente"||!!c.es_emergencia, par:i%2===0,
            onClick:()=>setVerDetalle(c),
            celdas:[
              <span style={{ fontFamily:"monospace", color:C.naranja, fontWeight:600, fontSize:12 }}>{c.folio}</span>,
              <span style={{ fontSize:12 }}>{c.nombre_solicitante}
                {c.es_emergencia&&<span style={{ marginLeft:6 }}><EmergenciaBadge small /></span>}
                {c.es_recordatorio&&<span style={{ marginLeft:4, fontSize:10, background:"#FFF3E0", color:C.naranja, padding:"1px 5px", borderRadius:8 }}>📝</span>}
              </span>,
              <span style={{ fontSize:12, color:"#666" }}>{c.direccion}</span>,
              <span style={{ fontSize:12 }}>{c.tipo_camino}</span>,
              <span style={{ fontSize:12, fontWeight:600, color:pc[c.prioridad]||C.verde }}>{c.prioridad}</span>,
              <Badge estado={c.estado} small />,
              <span style={{ fontSize:12, color:C.azul, fontWeight:600 }}>{c.fecha_inicio||"—"}</span>,
              <span style={{ fontSize:12, color:C.rojo, fontWeight:600 }}>{c.fecha_termino||"—"}</span>,
              <span style={{ fontSize:12, color:"#555" }}>{c.responsable||"—"}</span>,
              <div style={{ display:"flex", gap:4 }} onClick={e=>e.stopPropagation()}>
                {c.foto_antes?<a href={c.foto_antes} target="_blank" rel="noreferrer"><img src={c.foto_antes} alt="antes" style={{ width:30,height:30,objectFit:"cover",borderRadius:4,border:"1px solid #DDD" }} /></a>:<span style={{ fontSize:10, color:"#CCC" }}>—</span>}
                {c.foto_despues?<a href={c.foto_despues} target="_blank" rel="noreferrer"><img src={c.foto_despues} alt="dsp" style={{ width:30,height:30,objectFit:"cover",borderRadius:4,border:`2px solid ${C.verde}` }} /></a>:<span style={{ fontSize:10, color:"#CCC" }}>—</span>}
              </div>,
              <div onClick={e=>e.stopPropagation()}>
                <BotonesAccion
                  id={c.id} endpoint="caminos" estado={c.estado} color={C.naranja}
                  labelAsignar="🛤️ Asignar"
                  onAsignar={()=>setModalAsignarId(c.id)}
                  onEditar={()=>setEditando(c)}
                  onRecargar={onRecargar}
                />
              </div>
            ]
          }))}
          total={caminos.length}
        />
      )}
      {modalAsignarId && (
        <ModalAsignarServicio titulo="🛤️ Asignar Arreglo de Camino" color={C.naranja}
          onClose={()=>setModalAsignarId(null)} onConfirmar={handleAsignar} />
      )}
      {modalCerrarId && (
        <ModalCierre titulo="🛤️ Cerrar Arreglo de Camino" color={C.naranja}
          onClose={()=>setModalCerrarId(null)} onConfirmar={handleCerrar} />
      )}
      {editando && (
        <ModalEditar tipo="camino" registro={editando}
          onClose={()=>setEditando(null)}
          onGuardar={()=>{ setEditando(null); onRecargar(); }} />
      )}
      {verDetalle && (
        <ModalDetalleGenerico tipo="camino" registro={verDetalle} onClose={()=>setVerDetalle(null)} />
      )}
    </div>
  );
}
function ViewOperativos({ operativos, solicitudes, desmalezados, loading, onRecargar }) {
  const [paresDetectados, setParesDetectados] = useState([]);
  const [modalPar, setModalPar] = useState(null); // par seleccionado para crear operativo
  const [creando, setCreando] = useState(false);
  // Detectar pares batea+desmalezado cercanos (100m) en el frontend
  useEffect(() => {
    const bateasPendientes = solicitudes.filter(s => s.estado === "pendiente" && s.latitud && s.longitud);
    const desmalezadosPendientes = desmalezados.filter(d => d.estado === "pendiente" && d.latitud && d.longitud);
    const pares = [];
    const usados = new Set();
    for (const b of bateasPendientes) {
      for (const d of desmalezadosPendientes) {
        if (usados.has(b.id) || usados.has(d.id)) continue;
        const dist = calcDistancia(parseFloat(b.latitud), parseFloat(b.longitud), parseFloat(d.latitud), parseFloat(d.longitud));
        if (dist <= 100) {
          pares.push({ batea: b, desmalezado: d, distancia: Math.round(dist) });
          usados.add(b.id);
          usados.add(d.id);
        }
      }
    }
    setParesDetectados(pares);
  }, [solicitudes, desmalezados]);
  const calcDistancia = (lat1, lon1, lat2, lon2) => {
    const R = 6371000;
    const phi1 = lat1 * Math.PI/180, phi2 = lat2 * Math.PI/180;
    const dphi = (lat2-lat1) * Math.PI/180;
    const dlambda = (lon2-lon1) * Math.PI/180;
    const a = Math.sin(dphi/2)**2 + Math.cos(phi1)*Math.cos(phi2)*Math.sin(dlambda/2)**2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  };
  const handleCrearOperativo = async (fechaInicio, diasUso, responsable) => {
    if (!modalPar) return;
    setCreando(true);
    try {
      // Crear operativo conjunto
      const res = await fetch(`${API_URL}/api/operativos-conjuntos?solicitud_batea_id=${modalPar.batea.id}&desmalezado_id=${modalPar.desmalezado.id}`, { method:"POST" });
      const data = await res.json();
      if (!res.ok) { alert("❌ " + (data.detail||"Error")); setCreando(false); return; }
      // Asignar fechas al desmalezado
      await fetch(`${API_URL}/api/desmalezados/${modalPar.desmalezado.id}/asignar`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ fecha_inicio:fechaInicio, dias_uso:diasUso, responsable })
      });
      alert(`✅ Operativo Conjunto ${data.codigo} creado\n🗑️ Batea: ${data.numero_batea}\n📅 Inicio: ${new Date(fechaInicio).toLocaleDateString("es-CL")}\n⏱ Duración: ${diasUso} días`);
      setModalPar(null);
      onRecargar();
    } catch { alert("❌ Error de conexión"); }
    setCreando(false);
  };
  return (
    <div style={{ padding:28 }}>
      <h1 style={{ margin:"0 0 8px", fontSize:22, fontWeight:700, color:"#1A2A3A" }}>🔧 Operativos Conjuntos</h1>
      <p style={{ margin:"0 0 20px", color:"#666", fontSize:14 }}>Batea + Desmalezado en un mismo punto — un solo viaje, dos servicios</p>
      {/* Pares detectados automáticamente */}
      {paresDetectados.length > 0 && (
        <div style={{ marginBottom:24 }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12 }}>
            <h2 style={{ margin:0, fontSize:15, fontWeight:700, color:C.morado }}>🎯 Pares detectados automáticamente</h2>
            <span style={{ background:C.moradoS, color:C.morado, border:`1px solid ${C.morado}44`, borderRadius:20, padding:"2px 10px", fontSize:12, fontWeight:600 }}>{paresDetectados.length}</span>
          </div>
          <div style={{ display:"grid", gap:10 }}>
            {paresDetectados.map((par, i) => (
              <div key={i} style={{
                background:"#FFF", border:`2px solid ${C.morado}44`, borderLeft:`5px solid ${C.morado}`,
                borderRadius:12, padding:"16px 20px",
                display:"flex", justifyContent:"space-between", alignItems:"center", gap:16
              }}>
                <div style={{ flex:1 }}>
                  <div style={{ fontWeight:700, fontSize:14, color:C.morado, marginBottom:6 }}>
                    🔧 Par detectado — {par.distancia}m de distancia
                  </div>
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
                    <div style={{ background:C.azulS, borderRadius:8, padding:"10px 14px" }}>
                      <div style={{ fontSize:11, fontWeight:700, color:C.azul, marginBottom:3 }}>🗑️ BATEA</div>
                      <div style={{ fontSize:13, fontWeight:600 }}>{par.batea.nombre_vecino}</div>
                      <div style={{ fontSize:12, color:"#666" }}>{par.batea.direccion}</div>
                      <div style={{ fontSize:11, color:"#888", marginTop:2 }}>{par.batea.folio} · {par.batea.dias_pendiente}d pendiente</div>
                    </div>
                    <div style={{ background:C.verdeS, borderRadius:8, padding:"10px 14px" }}>
                      <div style={{ fontSize:11, fontWeight:700, color:C.verde, marginBottom:3 }}>🌿 DESMALEZADO</div>
                      <div style={{ fontSize:13, fontWeight:600 }}>{par.desmalezado.nombre_solicitante||"Sin nombre"}</div>
                      <div style={{ fontSize:12, color:"#666" }}>{par.desmalezado.direccion}</div>
                      <div style={{ fontSize:11, color:"#888", marginTop:2 }}>{par.desmalezado.folio} · {par.desmalezado.dias_pendiente}d pendiente</div>
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setModalPar(par)}
                  disabled={creando}
                  style={{
                    padding:"10px 18px", borderRadius:10, border:"none",
                    background:C.morado, color:"#FFF", fontSize:13, fontWeight:700,
                    cursor:"pointer", whiteSpace:"nowrap",
                    boxShadow:"0 2px 8px rgba(106,27,154,0.3)"
                  }}>
                  🔧 Crear Operativo
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      {/* Sin pares detectados */}
      {paresDetectados.length === 0 && !loading && operativos.length === 0 && (
        <div style={{ background:"#F3E5F5", border:"1px solid #CE93D8", borderRadius:12, padding:32, textAlign:"center", marginBottom:24 }}>
          <div style={{ fontSize:40, marginBottom:12 }}>🔍</div>
          <div style={{ fontSize:15, fontWeight:600, color:C.morado }}>Sin pares detectados actualmente</div>
          <div style={{ fontSize:13, color:"#888", marginTop:6, maxWidth:400, margin:"8px auto 0" }}>
            El sistema detecta automáticamente cuando hay una batea pendiente y un desmalezado pendiente dentro de 100 metros de distancia.
          </div>
        </div>
      )}
      {/* Operativos ya creados */}
      {operativos.length > 0 && (
        <div>
          <h2 style={{ fontSize:15, fontWeight:700, color:"#333", marginBottom:12 }}>📋 Operativos Creados</h2>
          <div style={{ display:"grid", gap:10 }}>
            {operativos.map(op => (
              <div key={op.id} style={{
                background:C.blanco, border:"1px solid #CE93D8",
                borderLeft:`4px solid ${C.morado}`, borderRadius:10, padding:"14px 18px"
              }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
                  <div>
                    <div style={{ fontWeight:700, fontSize:15, color:C.morado }}>{op.codigo}</div>
                    <div style={{ fontSize:13, color:"#555", marginTop:4 }}>
                      🗑️ Batea: <strong>{op.numero_batea}</strong> — {op.direccion_batea}
                    </div>
                    <div style={{ fontSize:13, color:"#555", marginTop:2 }}>
                      🌿 Desmalezado: {op.direccion_desmalezado}
                    </div>
                    <div style={{ fontSize:12, color:"#888", marginTop:4 }}>
                      📅 Planificado: {op.fecha_planificacion}
                    </div>
                  </div>
                  <Badge estado={op.estado} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {/* Modal crear operativo con fechas */}
      {modalPar && (
        <ModalAsignarServicio
          titulo="🔧 Crear Operativo Conjunto"
          color={C.morado}
          onClose={() => setModalPar(null)}
          onConfirmar={handleCrearOperativo}
        />
      )}
    </div>
  );
}
// ============ MAPA SIG: capas territoriales + dibujo ============
const SIG_BASE = "";
let _geomanPromise = null;
function cargarGeoman() {
  if (typeof window === "undefined") return Promise.reject();
  window.L = window.L || L;
  if (window.L.PM) return Promise.resolve();
  if (_geomanPromise) return _geomanPromise;
  _geomanPromise = new Promise((res, rej) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/leaflet-geoman.css";
    document.head.appendChild(css);
    const sc = document.createElement("script");
    sc.src = "/leaflet-geoman.min.js";
    sc.onload = () => res();
    sc.onerror = () => rej();
    document.body.appendChild(sc);
  });
  return _geomanPromise;
}

function CapaSIG({ meta, color }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let vivo = true;
    fetch(`${SIG_BASE}/${meta.archivo}`)
      .then(r => r.json())
      .then(d => { if (vivo) setData(d); })
      .catch(() => {});
    return () => { vivo = false; };
  }, [meta.archivo]);
  if (!data) return null;
  const col = color || meta.color;
  const esLinea = meta.tipo.includes("Line");
  const esPunto = meta.tipo.includes("Point");
  const estilo = esLinea
    ? { color: col, weight: 2.5, opacity: 0.9 }
    : { color: col, weight: 1.5, fillColor: col, fillOpacity: 0.2, opacity: 0.85 };
  return (
    <GeoJSON
      data={data}
      style={() => estilo}
      pointToLayer={esPunto ? (f, latlng) => L.circleMarker(latlng, { radius: 6, color: "#fff", weight: 1.5, fillColor: col, fillOpacity: 0.95 }) : undefined}
      onEachFeature={(f, layer) => {
        const pr = f.properties || {};
        const nom = pr.NOMBRE || pr.Name || pr.name || pr.nombre || pr.sector || pr.Nombre_Cer || pr.RefName || pr.Entity || "";
        layer.bindTooltip(String(nom || meta.nombre), { sticky: true });
      }}
    />
  );
}

function ControlDibujo({ onCount }) {
  const map = useMap();
  useEffect(() => {
    if (!map) return;
    let destruido = false;
    let fg = null;
    const H = { "Content-Type": "application/json", "ngrok-skip-browser-warning": "true" };
    const LS_KEY = "sig_dibujos_local";
    const lsLeer = () => { try { return JSON.parse(localStorage.getItem(LS_KEY) || "[]"); } catch (e) { return []; } };
    const lsEscribir = (a) => { try { localStorage.setItem(LS_KEY, JSON.stringify(a)); } catch (e) {} };
    const lsUpsert = (d) => { const a = lsLeer().filter(x => x.id !== d.id); a.push(d); lsEscribir(a); };
    const lsBorrar = (id) => lsEscribir(lsLeer().filter(x => x.id !== id));
    const nuevoId = () => "loc-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
    const pintar = (d) => {
      const capa = L.geoJSON({ type: "Feature", properties: {}, geometry: d.geometry }, {
        style: { color: d.color || "#E53935", weight: 3, fillColor: d.color || "#E53935", fillOpacity: 0.25 },
        pointToLayer: (f, ll) => L.circleMarker(ll, { radius: 7, color: "#fff", weight: 2, fillColor: d.color || "#E53935", fillOpacity: 0.95 })
      });
      capa.eachLayer(l => { l._dibId = d.id; l.bindPopup(`<b>${d.nombre}</b><br><small>${d.categoria || ""}</small>`); fg.addLayer(l); });
    };
    function contar() { if (fg && onCount) onCount(fg.getLayers().length); }
    async function cargarGuardados() {
      const vistos = new Set();
      lsLeer().forEach(d => { if (d.geometry) { pintar(d); vistos.add(d.id); } });
      try {
        const r = await fetch(`${API_URL}/api/sig/dibujos`, { headers: { "ngrok-skip-browser-warning": "true" } });
        const j = await r.json();
        (j.dibujos || []).forEach(d => { if (d.geometry && !vistos.has(d.id)) { pintar(d); lsUpsert(d); } });
      } catch (e) {}
      contar();
    }
    async function guardarEdicion(layer) {
      if (!layer || !layer._dibId) return;
      const gj = layer.toGeoJSON();
      const a = lsLeer(); const d = a.find(x => x.id === layer._dibId);
      if (d) { d.geometry = gj.geometry; lsEscribir(a); }
      try {
        await fetch(`${API_URL}/api/sig/dibujos/${layer._dibId}`, { method: "PUT", headers: H, body: JSON.stringify({ geometry: gj.geometry }) });
      } catch (e) {}
    }
    function init() {
      if (destruido) return;
      if (!map.pm && window.L && window.L.PM && window.L.PM.Map) {
        try { map.pm = new window.L.PM.Map(map); } catch (e) {}
      }
      if (!map.pm) return;
      fg = L.featureGroup().addTo(map);
      map.pm.setGlobalOptions({ layerGroup: fg });
      try { map.pm.setLang("es"); } catch (e) {}
      map.pm.addControls({
        position: "topright",
        drawMarker: true, drawPolyline: true, drawPolygon: true, drawRectangle: true,
        drawCircle: false, drawCircleMarker: false, drawText: false,
        editMode: true, dragMode: true, removalMode: true, cutPolygon: false, rotateMode: false
      });
      map.on("pm:create", async (e) => {
        const layer = e.layer;
        const nombre = window.prompt("Nombre del dibujo (ej: Cortafuego Sector 3):", "");
        if (!nombre) { try { fg.removeLayer(layer); map.removeLayer(layer); } catch (_) {} return; }
        const categoria = window.prompt("Categoría / capa (ej: Cortafuegos, Cordón de eucaliptus, Fundo cortafuego, Junta vecinos, Otros):", "Cortafuegos") || "Otros";
        const gj = layer.toGeoJSON();
        const t = (gj.geometry.type || "").toLowerCase();
        const tipo = t.includes("polygon") ? "polygon" : t.includes("line") ? "line" : "point";
        const id = nuevoId();
        const d = { id, nombre, categoria, color: "#E53935", tipo, geometry: gj.geometry };
        lsUpsert(d);
        layer._dibId = id;
        layer.bindPopup(`<b>${nombre}</b><br><small>${categoria}</small>`);
        try {
          const r = await fetch(`${API_URL}/api/sig/dibujos`, { method: "POST", headers: H, body: JSON.stringify({ nombre, categoria, color: "#E53935", tipo, geometry: gj.geometry }) });
          const j = await r.json();
          if (j && j.success && j.dibujo && j.dibujo.id) {
            const a = lsLeer().filter(x => x.id !== id); a.push({ ...d, id: j.dibujo.id }); lsEscribir(a);
            layer._dibId = j.dibujo.id;
          }
        } catch (e2) {}
        contar();
      });
      map.on("pm:remove", async (e) => {
        const id = e.layer && e.layer._dibId;
        if (id) { lsBorrar(id); try { await fetch(`${API_URL}/api/sig/dibujos/${id}`, { method: "DELETE", headers: { "ngrok-skip-browser-warning": "true" } }); } catch (_) {} }
        contar();
      });
      map.on("pm:update", (e) => guardarEdicion(e.layer));
      map.on("pm:dragend", (e) => guardarEdicion(e.layer));
      cargarGuardados();
    }
    cargarGeoman().then(init).catch(() => {});
    return () => {
      destruido = true;
      try { if (map.pm) map.pm.removeControls(); } catch (_) {}
      try { if (fg) map.removeLayer(fg); } catch (_) {}
    };
  }, [map]);
  return null;
}

function ViewMapa({ solicitudes, desmalezados, caminos, operativos, visitas, aseoCasos }) {
  const center = [-33.106, -71.668];
  const [manifest, setManifest] = useState(null);
  const [activas, setActivas] = useState(() => new Set());
  const [abierto, setAbierto] = useState(true);
  const [nDibujos, setNDibujos] = useState(0);
  const CAPAS_OP = [
    { id: "op_bateas", nombre: "Bateas", color: "#1565C0", emoji: "\uD83D\uDDD1\uFE0F" },
    { id: "op_aseo", nombre: "Aseo (denuncias)", color: "#00838F", emoji: "\u267B\uFE0F" },
    { id: "op_desmalezados", nombre: "Desmalezados", color: "#2E7D32", emoji: "\uD83C\uDF3F" },
    { id: "op_caminos", nombre: "Caminos", color: "#E65100", emoji: "\uD83D\uDEE4\uFE0F" },
    { id: "op_visitas", nombre: "Visitas t\u00e9cnicas", color: "#5E35B1", emoji: "\uD83E\uDDED" },
    { id: "op_operativos", nombre: "Operativos conjuntos", color: "#6A1B9A", emoji: "\uD83D\uDD27" },
  ];
  const [opActivas, setOpActivas] = useState(() => new Set(CAPAS_OP.map(c => c.id)));
  const toggleOp = (id) => setOpActivas(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [colores, setColores] = useState(() => { try { return JSON.parse(localStorage.getItem("sig_colores") || "{}"); } catch (e) { return {}; } });
  const setColor = (id, val) => setColores(prev => { const n = { ...prev, [id]: val }; try { localStorage.setItem("sig_colores", JSON.stringify(n)); } catch (e) {} return n; });
  const colEff = (c) => colores[c.id] || c.color;
  useEffect(() => {
    fetch(`${SIG_BASE}/capas.json`).then(r => r.json()).then(setManifest).catch(() => setManifest({ capas: [] }));
  }, []);
  const toggle = (id) => setActivas(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const capas = (manifest && manifest.capas) || [];
  const porId = {}; capas.forEach(c => { porId[c.id] = c; });
  const grupos = {}; capas.forEach(c => { (grupos[c.categoria] = grupos[c.categoria] || []).push(c); });
  const ordenCat = ["Base", "Riesgos", "Agua", "Áreas protegidas"];
  const cats = Object.keys(grupos).sort((a, b) => ((ordenCat.indexOf(a) + 1) || 99) - ((ordenCat.indexOf(b) + 1) || 99));

  const mkIcon = (emoji, color, size = 28) => L.divIcon({
    className: "",
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};border:3px solid #FFF;box-shadow:0 2px 6px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;font-size:${Math.round(size * 0.45)}px;">${emoji}</div>`,
    iconSize: [size, size], iconAnchor: [size / 2, size / 2]
  });
  const solC = solicitudes.filter(s => s.latitud && s.longitud && !isNaN(parseFloat(s.latitud)));
  const desC = desmalezados.filter(d => d.latitud && d.longitud && !isNaN(parseFloat(d.latitud)));
  const camC = caminos.filter(c => c.latitud && c.longitud && !isNaN(parseFloat(c.latitud)));
  const visC = (visitas || []).filter(v => v.latitud && v.longitud && !isNaN(parseFloat(v.latitud)));
  const aseoC = (aseoCasos || []).filter(a => a.latitud && a.longitud && !isNaN(parseFloat(a.latitud)));
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <div style={{ padding: "14px 28px 12px", background: "#FFF", borderBottom: "1px solid #E0E0E0" }}>
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700 }}>🗺️ Mapa SIG — Laguna Verde</h1>
        <div style={{ fontSize: 12, color: "#777", marginTop: 4 }}>Capas territoriales + dibujo de cortafuegos, sectores y más. Para dibujar usa la barra de herramientas (arriba a la derecha del mapa){nDibujos > 0 ? ` · ${nDibujos} dibujo(s) guardado(s)` : ""}.</div>
      </div>
      <div style={{ flex: 1, minHeight: 500, position: "relative" }}>
        <div style={{ position: "absolute", top: 12, left: 12, zIndex: 1000, width: 254, maxHeight: "calc(100% - 24px)", display: "flex", flexDirection: "column", background: "#FFF", borderRadius: 12, boxShadow: "0 4px 16px rgba(0,0,0,0.18)", overflow: "hidden" }}>
          <div onClick={() => setAbierto(a => !a)} style={{ padding: "11px 14px", background: C.verde, color: "#FFF", fontWeight: 700, fontSize: 14, cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>📑 Capas{activas.size > 0 ? ` (${activas.size})` : ""}</span>
            <span>{abierto ? "▾" : "▸"}</span>
          </div>
          {abierto && (
            <div style={{ overflowY: "auto", padding: "6px 2px 10px" }}>
              <div style={{ marginTop: 6 }}>
                <div style={{ padding: "4px 14px", fontSize: 11, fontWeight: 800, color: "#999", textTransform: "uppercase", letterSpacing: 0.5 }}>Operacional</div>
                {CAPAS_OP.map(c => (
                  <label key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 14px", fontSize: 12.5, cursor: "pointer" }}>
                    <input type="checkbox" checked={opActivas.has(c.id)} onChange={() => toggleOp(c.id)} style={{ accentColor: c.color, width: 15, height: 15 }} />
                    <span style={{ width: 16, textAlign: "center" }}>{c.emoji}</span>
                    <span style={{ color: "#333" }}>{c.nombre}</span>
                  </label>
                ))}
              </div>
              {capas.length === 0 && <div style={{ padding: 14, fontSize: 12, color: "#999" }}>Cargando capas…</div>}
              {cats.map(cat => (
                <div key={cat} style={{ marginTop: 6 }}>
                  <div style={{ padding: "4px 14px", fontSize: 11, fontWeight: 800, color: "#999", textTransform: "uppercase", letterSpacing: 0.5 }}>{cat}</div>
                  {grupos[cat].map(c => (
                    <div key={c.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 14px", fontSize: 12.5 }}>
                      <input type="color" value={colEff(c)} onChange={e => setColor(c.id, e.target.value)} title="Cambiar color de la capa" style={{ width: 20, height: 20, padding: 0, border: "1px solid #ccc", borderRadius: 4, background: "none", cursor: "pointer", flexShrink: 0 }} />
                      <label style={{ display: "flex", alignItems: "center", gap: 7, cursor: "pointer", flex: 1 }}>
                        <input type="checkbox" checked={activas.has(c.id)} onChange={() => toggle(c.id)} style={{ accentColor: colEff(c), width: 15, height: 15 }} />
                        <span style={{ color: "#333" }}>{c.nombre}</span>
                      </label>
                    </div>
                  ))}
                </div>
              ))}
              {activas.size > 0 && <div onClick={() => setActivas(new Set())} style={{ margin: "8px 14px 2px", fontSize: 11.5, color: C.rojo, cursor: "pointer", textAlign: "right" }}>Apagar todas</div>}
            </div>
          )}
        </div>
        <MapContainer center={center} zoom={14} style={{ height: "100%", width: "100%" }}>
          <TileLayer attribution='&copy; OpenStreetMap' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          {Array.from(activas).map(id => { if (!porId[id]) return null; const col = colores[id] || porId[id].color; return <CapaSIG key={`${id}-${col}`} meta={porId[id]} color={col} />; })}
          {opActivas.has("op_bateas") && (<LayerGroup>
            {solC.map(s => (
              <Marker key={s.id} position={[parseFloat(s.latitud), parseFloat(s.longitud)]} icon={mkIcon("\uD83D\uDDD1\uFE0F", s.nivel_alerta === "critica" ? "#C62828" : "#1565C0")}>
                <Popup>
                  <div style={{ minWidth: 200, fontFamily: "sans-serif" }}>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{s.nombre_vecino}</div>
                    <div style={{ fontSize: 12, color: "#666" }}>{s.direccion}</div>
                    {s.foto_url && <img src={s.foto_url} alt="foto" style={{ width: "100%", borderRadius: 6, margin: "6px 0", maxHeight: 100, objectFit: "cover" }} />}
                    <div style={{ display: "flex", gap: 6, margin: "6px 0" }}><Badge estado={s.estado} small /><Badge alerta={s.nivel_alerta} small /></div>
                    <div style={{ fontSize: 11, color: "#888" }}>{s.folio} \u00b7 {s.dias_pendiente} d\u00edas</div>
                  </div>
                </Popup>
                <Tooltip>{s.nombre_vecino}</Tooltip>
              </Marker>
            ))}
          </LayerGroup>)}
          {opActivas.has("op_aseo") && (<LayerGroup>
            {aseoC.map(a => (
              <Marker key={`aseo-${a.id}`} position={[parseFloat(a.latitud), parseFloat(a.longitud)]} icon={mkIcon("\u267B\uFE0F", "#00838F")}>
                <Popup>
                  <div style={{ minWidth: 200, fontFamily: "sans-serif" }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: "#00838F" }}>\u267B\uFE0F {a.folio}</div>
                    <div style={{ fontSize: 12 }}>{a.tipo_texto || a.tipo}</div>
                    {a.sector && <div style={{ fontSize: 12, color: "#666" }}>{a.sector}</div>}
                    {a.descripcion && <div style={{ fontSize: 12, margin: "4px 0", color: "#555" }}>{a.descripcion}</div>}
                    {a.fotos && a.fotos[0] && <img src={a.fotos[0]} alt="foto" style={{ width: "100%", borderRadius: 6, margin: "6px 0", maxHeight: 90, objectFit: "cover" }} />}
                    <div style={{ fontSize: 11, color: "#888" }}>{a.estado_texto || a.estado}</div>
                  </div>
                </Popup>
              </Marker>
            ))}
          </LayerGroup>)}
          {opActivas.has("op_desmalezados") && (<LayerGroup>
            {desC.map(d => (
              <Marker key={d.id} position={[parseFloat(d.latitud), parseFloat(d.longitud)]} icon={mkIcon("\uD83C\uDF3F", "#2E7D32")}>
                <Popup>
                  <div style={{ minWidth: 200, fontFamily: "sans-serif" }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: C.verde }}>\uD83C\uDF3F {d.folio}</div>
                    <div style={{ fontSize: 12 }}>{d.direccion}</div>
                    {d.foto_antes && <img src={d.foto_antes} alt="antes" style={{ width: "100%", borderRadius: 6, margin: "6px 0", maxHeight: 80, objectFit: "cover" }} />}
                    <Badge estado={d.estado} small />
                  </div>
                </Popup>
              </Marker>
            ))}
          </LayerGroup>)}
          {opActivas.has("op_caminos") && (<LayerGroup>
            {camC.map(c => (
              <Marker key={c.id} position={[parseFloat(c.latitud), parseFloat(c.longitud)]} icon={mkIcon("\uD83D\uDEE4\uFE0F", "#E65100")}>
                <Popup>
                  <div style={{ minWidth: 200, fontFamily: "sans-serif" }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: C.naranja }}>\uD83D\uDEE4\uFE0F {c.folio}</div>
                    <div style={{ fontSize: 12 }}>{c.direccion} \u2014 {c.tipo_camino}</div>
                    {c.foto_antes && <img src={c.foto_antes} alt="antes" style={{ width: "100%", borderRadius: 6, margin: "6px 0", maxHeight: 80, objectFit: "cover" }} />}
                    <div style={{ fontSize: 12, marginTop: 4 }}>Prioridad: <strong>{c.prioridad}</strong></div>
                  </div>
                </Popup>
              </Marker>
            ))}
          </LayerGroup>)}
          {opActivas.has("op_visitas") && (<LayerGroup>
            {visC.map(v => (
              <Marker key={`vis-${v.id}`} position={[parseFloat(v.latitud), parseFloat(v.longitud)]} icon={mkIcon("\uD83E\uDDED", "#5E35B1")}>
                <Popup>
                  <div style={{ minWidth: 200, fontFamily: "sans-serif" }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: "#5E35B1" }}>\uD83E\uDDED {v.folio}</div>
                    <div style={{ fontSize: 12 }}>{v.direccion}</div>
                    <Badge estado={v.estado} small />
                  </div>
                </Popup>
              </Marker>
            ))}
          </LayerGroup>)}
          {opActivas.has("op_operativos") && (<LayerGroup>
            {operativos.filter(o => o.centroide_lat && o.centroide_lon).map(o => (
              <Marker key={o.id} position={[o.centroide_lat, o.centroide_lon]} icon={mkIcon("\uD83D\uDD27", "#6A1B9A", 34)}>
                <Popup>
                  <div style={{ minWidth: 200, fontFamily: "sans-serif" }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: C.morado }}>\uD83D\uDD27 {o.codigo}</div>
                    <div style={{ fontSize: 12 }}>Batea: {o.numero_batea}</div>
                    <div style={{ fontSize: 12 }}>Vecino: {o.nombre_vecino}</div>
                    <Badge estado={o.estado} small />
                  </div>
                </Popup>
              </Marker>
            ))}
          </LayerGroup>)}
          {opActivas.has("op_bateas") && (<LayerGroup>
            {solC.filter(s => s.estado === "pendiente").map(s => (
              <Circle key={`c-${s.id}`} center={[parseFloat(s.latitud), parseFloat(s.longitud)]} radius={100}
                pathOptions={{ color: s.nivel_alerta === "critica" ? "#C62828" : "#1565C0", fillOpacity: 0.05, weight: 1, dashArray: "6 4" }} />
            ))}
          </LayerGroup>)}
          <ControlDibujo onCount={setNDibujos} />
        </MapContainer>
      </div>
    </div>
  );
}

function ViewAlertas({ solicitudes, desmalezados, caminos }) {
  const emergenciasBatea = solicitudes.filter(s=>s.es_emergencia&&s.estado==="pendiente");
  const emergenciasDesmalezado = desmalezados.filter(d=>d.es_emergencia&&d.estado==="pendiente");
  const emergenciasCamino = caminos.filter(c=>c.es_emergencia&&c.estado==="pendiente");
  const totalEmergencias = emergenciasBatea.length + emergenciasDesmalezado.length + emergenciasCamino.length;
  const criticas = solicitudes.filter(s=>s.nivel_alerta==="critica"&&s.estado==="pendiente"&&!s.es_emergencia);
  const advertencias = solicitudes.filter(s=>s.nivel_alerta==="advertencia"&&s.estado==="pendiente");
  const caminosUrgentes = caminos.filter(c=>c.prioridad==="urgente"&&c.estado==="pendiente"&&!c.es_emergencia);
  return (
    <div style={{ padding:28 }}>
      <h1 style={{ margin:"0 0 20px", fontSize:22, fontWeight:700, color:"#1A2A3A" }}>🔔 Sistema de Alertas</h1>
      {totalEmergencias > 0 && (
        <div style={{ marginBottom:24 }}>
          <h2 style={{ fontSize:16, fontWeight:800, color:"#C62828", marginBottom:12 }}>🚨 Emergencias Activas — Prioridad Inmediata</h2>
          <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
            {emergenciasBatea.map(s=>(
              <div key={s.id} style={{ background:"#FFEBEE", border:"2px solid #C62828", borderRadius:10, padding:"12px 18px", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                <div><span style={{ fontWeight:700 }}>🗑️ {s.nombre_vecino}</span> — {s.direccion} <span style={{ fontSize:11, color:"#888" }}>({s.folio})</span></div>
                <EmergenciaBadge />
              </div>
            ))}
            {emergenciasDesmalezado.map(d=>(
              <div key={d.id} style={{ background:"#FFEBEE", border:"2px solid #C62828", borderRadius:10, padding:"12px 18px", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                <div><span style={{ fontWeight:700 }}>🌿 {d.nombre_solicitante||"Sin nombre"}</span> — {d.direccion} <span style={{ fontSize:11, color:"#888" }}>({d.folio})</span></div>
                <EmergenciaBadge />
              </div>
            ))}
            {emergenciasCamino.map(c=>(
              <div key={c.id} style={{ background:"#FFEBEE", border:"2px solid #C62828", borderRadius:10, padding:"12px 18px", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                <div><span style={{ fontWeight:700 }}>🛤️ {c.nombre_solicitante||"Registro interno"}</span> — {c.direccion} <span style={{ fontSize:11, color:"#888" }}>({c.folio})</span></div>
                <EmergenciaBadge />
              </div>
            ))}
          </div>
        </div>
      )}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:16, marginBottom:28 }}>
        <div style={{ background:"#FFEBEE", border:"2px solid #C62828", borderRadius:12, padding:"14px 18px", textAlign:"center" }}>
          <div style={{ fontSize:34, fontWeight:800, color:"#C62828" }}>{totalEmergencias}</div>
          <div style={{ fontSize:13, fontWeight:600, color:"#C62828" }}>🚨 Emergencias</div>
          <div style={{ fontSize:11, color:"#888", marginTop:3 }}>Prioridad inmediata</div>
        </div>
        <div style={{ background:C.rojoS, border:"1px solid #FFCDD2", borderRadius:12, padding:"14px 18px", textAlign:"center" }}>
          <div style={{ fontSize:34, fontWeight:800, color:C.rojo }}>{criticas.length}</div>
          <div style={{ fontSize:13, fontWeight:600, color:C.rojo }}>🔴 Bateas Críticas</div>
          <div style={{ fontSize:11, color:"#888", marginTop:3 }}>≥20 días</div>
        </div>
        <div style={{ background:C.naranjaS, border:"1px solid #FFE0B2", borderRadius:12, padding:"14px 18px", textAlign:"center" }}>
          <div style={{ fontSize:34, fontWeight:800, color:C.naranja }}>{advertencias.length}</div>
          <div style={{ fontSize:13, fontWeight:600, color:C.naranja }}>⚠️ Advertencia</div>
          <div style={{ fontSize:11, color:"#888", marginTop:3 }}>11-19 días</div>
        </div>
        <div style={{ background:C.verdeS, border:"1px solid #C8E6C9", borderRadius:12, padding:"14px 18px", textAlign:"center" }}>
          <div style={{ fontSize:34, fontWeight:800, color:C.verde }}>{desmalezados.filter(d=>d.estado==="pendiente").length}</div>
          <div style={{ fontSize:13, fontWeight:600, color:C.verde }}>🌿 Desmalezados</div>
          <div style={{ fontSize:11, color:"#888", marginTop:3 }}>Pendientes</div>
        </div>
      </div>
      {criticas.length>0 && (
        <div style={{ marginBottom:20 }}>
          <h2 style={{ fontSize:15, fontWeight:700, color:C.rojo, marginBottom:10 }}>🔴 Bateas Críticas — Atención Inmediata</h2>
          {criticas.map(s=>(
            <div key={s.id} style={{ background:"#FFF", border:`1px solid ${C.rojo}33`, borderLeft:`4px solid ${C.rojo}`, borderRadius:10, padding:"12px 18px", display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
              <div>
                <div style={{ fontWeight:600, fontSize:14 }}>{s.nombre_vecino}</div>
                <div style={{ fontSize:12, color:"#666" }}>{s.direccion} · {s.folio}</div>
              </div>
              <div style={{ textAlign:"center" }}>
                <div style={{ fontSize:26, fontWeight:700, color:C.rojo }}>{s.dias_pendiente}</div>
                <div style={{ fontSize:11, color:"#888" }}>días</div>
              </div>
            </div>
          ))}
        </div>
      )}
      {caminosUrgentes.length>0 && (
        <div>
          <h2 style={{ fontSize:15, fontWeight:700, color:C.naranja, marginBottom:10 }}>🛤️ Caminos Urgentes</h2>
          {caminosUrgentes.map(c=>(
            <div key={c.id} style={{ background:"#FFF", border:`1px solid ${C.naranja}33`, borderLeft:`4px solid ${C.naranja}`, borderRadius:10, padding:"12px 18px", display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
              <div>
                <div style={{ fontWeight:600, fontSize:14 }}>{c.direccion}</div>
                <div style={{ fontSize:12, color:"#666" }}>{c.tipo_camino} · {c.folio}</div>
              </div>
              <div style={{ fontSize:12, fontWeight:700, color:C.rojo }}>URGENTE</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
function ModalClusteringResultado({ resultado, onClose }) {
  if (!resultado) return null;
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.55)", zIndex:1000, display:"flex", alignItems:"center", justifyContent:"center", padding:24 }}>
      <div style={{ background:"#FFF", borderRadius:16, padding:32, maxWidth:560, width:"100%", boxShadow:"0 20px 60px rgba(0,0,0,0.3)" }}>
        <div style={{ textAlign:"center", marginBottom:20 }}>
          <div style={{ fontSize:48, marginBottom:8 }}>✅</div>
          <h2 style={{ margin:0, fontSize:20, fontWeight:700 }}>Clustering Completado</h2>
          <p style={{ margin:"6px 0 0", color:"#666", fontSize:14 }}>{resultado.mensaje}</p>
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:20 }}>
          {[["Grupos creados",resultado.grupos_creados,C.verde],["Bateas asignadas",resultado.bateas_asignadas,C.azul],["Vecinos atendidos",resultado.solicitudes_agrupadas,"#7B1FA2"],["Bateas evitadas",resultado.grupos_omitidos,C.naranja]].map(([label,value,color])=>(
            <div key={label} style={{ background:"#F8FAFE", borderRadius:10, padding:"12px", textAlign:"center" }}>
              <div style={{ fontSize:26, fontWeight:700, color }}>{value}</div>
              <div style={{ fontSize:11, color:"#666", marginTop:2 }}>{label}</div>
            </div>
          ))}
        </div>
        {resultado.detalle_grupos?.length>0 && (
          <div style={{ background:"#F8FAFE", borderRadius:10, padding:12, marginBottom:16, maxHeight:180, overflowY:"auto" }}>
            {resultado.detalle_grupos.map((g,i)=>(
              <div key={i} style={{ padding:"6px 0", borderBottom:"1px solid #E0E0E0", fontSize:12 }}>
                <span style={{ fontWeight:600, color:C.azul }}>{g.numero_batea}</span> — {g.vecinos} vecino(s): {g.nombres?.join(", ")}
                {g.incompleto && <span style={{ marginLeft:6, color:"#E65100", fontWeight:600 }}>⚠ sin coordenadas</span>}
              </div>
            ))}
          </div>
        )}
        <button onClick={onClose} style={{ width:"100%", padding:"12px", borderRadius:10, border:"none", background:C.azul, color:"#FFF", fontSize:15, fontWeight:700, cursor:"pointer" }}>Aceptar</button>
      </div>
    </div>
  );
}
// ── MODAL ASIGNAR BATEA CON FECHA INICIO Y DÍAS EDITABLES ────────────────────
function ModalAsignarBatea({ onClose, onConfirmar, ids }) {
  const hoy = new Date().toISOString().split("T")[0];
  const puntual = Array.isArray(ids) && ids.length > 0;
  const [fechaInicio, setFechaInicio] = useState(hoy);
  const [diasUso, setDiasUso] = useState(7);
  const [preview, setPreview] = useState(null);
  const [cargando, setCargando] = useState(true);
  const opciones = [3, 5, 7, 10, 14, 21, 30, 45, 60];
  useEffect(() => {
    const cargar = async () => {
      try {
        const res = await fetch(`${API_URL}/api/clustering/preview?radio_metros=100${puntual?`&ids=${ids.join(",")}`:""}`);
        if (res.ok) { const d = await res.json(); setPreview(d); }
      } catch {}
      setCargando(false);
    };
    cargar();
  }, []);
  // Calcular fecha de término en base a fecha inicio + días
  const calcFechaTermino = () => {
    const d = new Date(fechaInicio);
    d.setDate(d.getDate() + diasUso);
    return d.toLocaleDateString("es-CL");
  };
  const formatFechaInicio = () => {
    const d = new Date(fechaInicio);
    return d.toLocaleDateString("es-CL");
  };
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:2000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div style={{ background:"#FFF", borderRadius:16, width:"100%", maxWidth:580, maxHeight:"92vh", overflowY:"auto", boxShadow:"0 20px 60px rgba(0,0,0,0.35)" }}>
        {/* Header */}
        <div style={{ padding:"20px 24px", background:C.azul, borderRadius:"16px 16px 0 0", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <div>
            <h2 style={{ margin:0, color:"#FFF", fontSize:17, fontWeight:700 }}>{puntual ? "🗑️ Asignar Batea — Caso especial" : "🗑️ Asignar Bateas Comunitarias"}</h2>
            <p style={{ margin:"2px 0 0", color:"#90CAF9", fontSize:13 }}>{puntual ? "Solo se asigna la solicitud elegida; las demás pendientes no se tocan" : "Configure fechas y días de uso — se informará a los vecinos"}</p>
          </div>
          <button onClick={onClose} style={{ background:"rgba(255,255,255,0.2)", border:"none", color:"#FFF", width:34, height:34, borderRadius:"50%", cursor:"pointer", fontSize:20 }}>×</button>
        </div>
        <div style={{ padding:24, display:"flex", flexDirection:"column", gap:18 }}>
          {/* Vista previa clustering */}
          {cargando ? (
            <div style={{ textAlign:"center", padding:16, color:"#888", fontSize:14 }}>⏳ Analizando solicitudes pendientes...</div>
          ) : preview && (
            <div style={{ background:C.azulS, borderRadius:10, padding:"14px 16px", border:"1px solid #BBDEFB" }}>
              <div style={{ fontWeight:700, color:C.azul, fontSize:13, marginBottom:10 }}>📊 Vista previa del clustering</div>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
                <div style={{ background:"#FFF", borderRadius:8, padding:"10px 14px", textAlign:"center" }}>
                  <div style={{ fontSize:26, fontWeight:700, color:C.azul }}>{preview.total_pendientes}</div>
                  <div style={{ fontSize:12, color:"#666" }}>Solicitudes pendientes</div>
                </div>
                <div style={{ background:"#FFF", borderRadius:8, padding:"10px 14px", textAlign:"center" }}>
                  <div style={{ fontSize:26, fontWeight:700, color:C.verde }}>{preview.grupos_estimados}</div>
                  <div style={{ fontSize:12, color:"#666" }}>Grupos a crear</div>
                </div>
              </div>
              {preview.sin_coordenadas > 0 && (
                <div style={{ marginTop:10, background:"#FFF3E0", border:"1px solid #FFE0B2", borderRadius:8, padding:"8px 12px", fontSize:12, color:"#E65100" }}>
                  ⚠️ {preview.sin_coordenadas} solicitud(es) sin coordenadas — se asignarán igual, cada una como grupo individual (no se pudieron agrupar por cercanía).
                </div>
              )}
              {preview.grupos?.length > 0 && (
                <div style={{ marginTop:10, maxHeight:90, overflowY:"auto" }}>
                  {preview.grupos.map((g, i) => (
                    <div key={i} style={{ fontSize:12, color:"#555", padding:"3px 0", borderBottom:"1px solid #E3F2FD" }}>
                      Grupo {i+1}: {g.vecinos} vecino(s) — máx {g.dias_max} días pendiente
                      {g.incompleto && <span style={{ marginLeft:6, color:"#E65100", fontWeight:600 }}>⚠ sin coordenadas</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          {/* Fecha de inicio EDITABLE */}
          <div style={{ background:"#F8FAFE", borderRadius:10, padding:16 }}>
            <div style={{ fontWeight:700, fontSize:14, color:"#333", marginBottom:12 }}>
              📅 Fecha de inicio de la asignación
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:12 }}>
              <input
                type="date"
                value={fechaInicio}
                onChange={e => setFechaInicio(e.target.value)}
                style={{
                  padding:"10px 14px", borderRadius:8, border:`2px solid ${C.azul}`,
                  fontSize:14, outline:"none", background:"#FFF",
                  color:C.azul, fontWeight:600, cursor:"pointer"
                }}
              />
              <div style={{ fontSize:13, color:"#555" }}>
                {fechaInicio === hoy
                  ? "📌 Hoy — asignación inmediata"
                  : `📌 Asignación programada para el ${formatFechaInicio()}`
                }
              </div>
            </div>
            <div style={{ marginTop:10, fontSize:12, color:"#888" }}>
              💡 Puedes programar la asignación para una fecha futura y notificar a los vecinos con anticipación.
            </div>
          </div>
          {/* Días de uso */}
          <div style={{ background:"#F8FAFE", borderRadius:10, padding:16 }}>
            <div style={{ fontWeight:700, fontSize:14, color:"#333", marginBottom:12 }}>⏱ Días de uso de la batea</div>
            <div style={{ display:"flex", flexWrap:"wrap", gap:8, marginBottom:14 }}>
              {opciones.map(d => (
                <button key={d} onClick={() => setDiasUso(d)} style={{
                  padding:"8px 14px", borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer",
                  background: diasUso===d ? C.azul : "#FFF",
                  color: diasUso===d ? "#FFF" : "#555",
                  border: diasUso===d ? `2px solid ${C.azul}` : "1px solid #DDD",
                  transition:"all 0.15s"
                }}>
                  {d} días
                </button>
              ))}
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:10 }}>
              <span style={{ fontSize:13, color:"#555" }}>O ingresa manualmente:</span>
              <input
                type="number" min={1} max={365} value={diasUso}
                onChange={e => setDiasUso(Math.max(1, Math.min(365, parseInt(e.target.value)||1)))}
                style={{ width:80, padding:"8px 10px", borderRadius:8, border:`2px solid ${C.azul}`, fontSize:14, textAlign:"center", outline:"none", fontWeight:600, color:C.azul }}
              />
              <span style={{ fontSize:13, color:"#555" }}>días</span>
            </div>
          </div>
          {/* Resumen final para vecinos */}
          <div style={{ background:C.verdeS, border:"1px solid #C8E6C9", borderRadius:10, padding:"14px 18px" }}>
            <div style={{ fontWeight:700, fontSize:13, color:C.verde, marginBottom:8 }}>
              📋 Información que recibirán los vecinos
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:10 }}>
              <div style={{ background:"#FFF", borderRadius:8, padding:"10px", textAlign:"center" }}>
                <div style={{ fontSize:11, color:"#888", marginBottom:4 }}>FECHA INICIO</div>
                <div style={{ fontSize:14, fontWeight:700, color:C.azul }}>{formatFechaInicio()}</div>
              </div>
              <div style={{ background:"#FFF", borderRadius:8, padding:"10px", textAlign:"center" }}>
                <div style={{ fontSize:11, color:"#888", marginBottom:4 }}>DURACIÓN</div>
                <div style={{ fontSize:14, fontWeight:700, color:C.naranja }}>{diasUso} días</div>
              </div>
              <div style={{ background:"#FFF", borderRadius:8, padding:"10px", textAlign:"center" }}>
                <div style={{ fontSize:11, color:"#888", marginBottom:4 }}>FECHA TÉRMINO</div>
                <div style={{ fontSize:14, fontWeight:700, color:C.rojo }}>{calcFechaTermino()}</div>
              </div>
            </div>
          </div>
          <div style={{ background:"#FFF3E0", border:"1px solid #FFE0B2", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.naranja }}>
            {puntual
              ? "⚠️ Caso especial: se asignará únicamente la solicitud elegida. Las demás solicitudes pendientes (incluidas las más antiguas) no se modifican."
              : "⚠️ El sistema priorizará automáticamente las solicitudes más antiguas y críticas — y siempre primero las marcadas como Emergencia. Las bateas se asignarán solo a vecinos sin batea activa cercana."}
          </div>
          {!cargando && (!preview || preview.total_pendientes === 0) && (
            <div style={{ background:"#FFEBEE", border:"1px solid #FFCDD2", borderRadius:8, padding:"10px 14px", fontSize:12, color:"#C62828" }}>
              {!preview
                ? "❌ No se pudo consultar al servidor. Revisa la conexión e inténtalo de nuevo."
                : (puntual
                    ? "❌ Esta solicitud no está en estado Pendiente (ya fue asignada, finalizada o agrupada), por eso no se puede asignar."
                    : "❌ No hay solicitudes pendientes para asignar.")}
            </div>
          )}
          {/* Botones */}
          <div style={{ display:"flex", gap:12, justifyContent:"flex-end" }}>
            <button onClick={onClose} style={{ padding:"10px 24px", borderRadius:8, border:"1px solid #DDD", background:"#FFF", fontSize:14, cursor:"pointer" }}>Cancelar</button>
            <button
              onClick={() => onConfirmar(diasUso, fechaInicio)}
              disabled={!preview || preview.total_pendientes === 0}
              style={{
                padding:"10px 28px", borderRadius:8, border:"none",
                background: (!preview || preview.total_pendientes === 0) ? "#888" : C.azul,
                color:"#FFF", fontSize:14, fontWeight:700,
                cursor: (!preview || preview.total_pendientes === 0) ? "not-allowed" : "pointer",
                display:"flex", alignItems:"center", gap:8
              }}>
              🗑️ Confirmar Asignación
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
// ═══════════════════════════════════════════════════════════════════════════════
// OPERATIVO CENTRAL
// ═══════════════════════════════════════════════════════════════════════════════
const TIPOS_OPERATIVO = [
  "general","bateas","desmalezado","arreglo_caminos","limpieza",
  "pavimentación","iluminación","areas_verdes","emergencia","otro"
];
const COLOR_OC = "#1B5E20";
const BG_OC = "#E8F5E9";
function ModalNuevoOperativoCentral({ onClose, onGuardar }) {
  const hoy = new Date().toISOString().split("T")[0];
  const [form, setForm] = useState({
    titulo:"", descripcion:"", tipo_operativo:"general",
    departamento:"", responsable_principal:"",
    prioridad:"normal", sector:"", fecha_programada:hoy,
    latitud:"", longitud:"", observaciones:""
  });
  const [equipo, setEquipo] = useState([]);
  const [nuevoMiembro, setNuevoMiembro] = useState("");
  const [servicios, setServicios] = useState([]);
  const [fotosAntes, setFotosAntes] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  const toggleServicio = (s) => setServicios(prev => prev.includes(s) ? prev.filter(x=>x!==s) : [...prev,s]);
  const agregarMiembro = () => { if (nuevoMiembro.trim()) { setEquipo(e=>[...e,nuevoMiembro.trim()]); setNuevoMiembro(""); } };
  const handleGuardar = async () => {
    if (!form.titulo.trim()) { setError("El título es obligatorio"); return; }
    setGuardando(true);
    try {
      const lat = form.latitud && !isNaN(parseFloat(form.latitud)) ? parseFloat(form.latitud) : null;
      const lon = form.longitud && !isNaN(parseFloat(form.longitud)) ? parseFloat(form.longitud) : null;
      const res = await fetch(`${API_URL}/api/operativos-centrales`, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ ...form, latitud:lat, longitud:lon, equipo, servicios_incluidos:servicios, fotos_antes:fotosAntes })
      });
      const data = await res.json();
      if (res.ok) { alert(`✅ ${data.mensaje}`); onGuardar(); }
      else setError(data.detail||"Error al guardar");
    } catch { setError("Error de conexión"); }
    setGuardando(false);
  };
  const serviciosOpts = ["🗑️ Bateas","🌿 Desmalezado","🛤️ Arreglo Caminos","💡 Iluminación","🌳 Áreas Verdes","🧹 Limpieza","🚧 Pavimentación","🔧 Mantención","🚒 Emergencia","📋 Otro"];
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:3000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div style={{ background:"#FFF", borderRadius:16, width:"100%", maxWidth:680, maxHeight:"92vh", overflowY:"auto", boxShadow:"0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding:"18px 24px", background:COLOR_OC, borderRadius:"16px 16px 0 0", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <div>
            <h2 style={{ margin:0, color:"#FFF", fontSize:17, fontWeight:700 }}>🏛️ Nuevo Operativo Central</h2>
            <p style={{ margin:"2px 0 0", color:"rgba(255,255,255,0.8)", fontSize:12 }}>Operativo ejecutado desde la Dirección de Operaciones</p>
          </div>
          <button onClick={onClose} style={{ background:"rgba(255,255,255,0.2)", border:"none", color:"#FFF", width:32, height:32, borderRadius:"50%", cursor:"pointer", fontSize:18 }}>×</button>
        </div>
        <div style={{ padding:22, display:"flex", flexDirection:"column", gap:16 }}>
          {error && <div style={{ background:"#FFEBEE", border:"1px solid #FFCDD2", borderRadius:8, padding:"10px 14px", fontSize:13, color:C.rojo }}>{error}</div>}
          <SeccionForm titulo="📋 Identificación del Operativo" color={COLOR_OC}>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
              <div style={{ gridColumn:"1/-1" }}>
                <Field label="Título del Operativo" required>
                  <input style={inp} value={form.titulo} onChange={e=>set("titulo",e.target.value)} placeholder="Ej: Operativo Limpieza Sector Norte — Junio 2026" />
                </Field>
              </div>
              <Field label="Tipo de Operativo">
                <select style={inp} value={form.tipo_operativo} onChange={e=>set("tipo_operativo",e.target.value)}>
                  {TIPOS_OPERATIVO.map(t=><option key={t} value={t}>{t.charAt(0).toUpperCase()+t.slice(1).replace("_"," ")}</option>)}
                </select>
              </Field>
              <Field label="Prioridad">
                <select style={inp} value={form.prioridad} onChange={e=>set("prioridad",e.target.value)}>
                  <option value="normal">Normal</option>
                  <option value="alta">Alta</option>
                  <option value="urgente">Urgente</option>
                </select>
              </Field>
              <Field label="Departamento / Dirección">
                <input style={inp} value={form.departamento} onChange={e=>set("departamento",e.target.value)} placeholder="Dirección de Operaciones" />
              </Field>
              <Field label="Responsable Principal">
                <input style={inp} value={form.responsable_principal} onChange={e=>set("responsable_principal",e.target.value)} placeholder="Nombre del responsable" />
              </Field>
              <Field label="Sector / Área">
                <input style={inp} value={form.sector} onChange={e=>set("sector",e.target.value)} placeholder="Sector Norte, Villa X..." />
              </Field>
              <Field label="Fecha Programada">
                <input style={inp} type="date" value={form.fecha_programada} onChange={e=>set("fecha_programada",e.target.value)} />
              </Field>
              <div style={{ gridColumn:"1/-1" }}>
                <Field label="Descripción">
                  <textarea style={{...inp, minHeight:70, resize:"vertical"}} value={form.descripcion} onChange={e=>set("descripcion",e.target.value)} placeholder="Descripción del operativo, objetivos, alcance..." />
                </Field>
              </div>
            </div>
          </SeccionForm>
          {/* Equipo */}
          <div style={{ background:"#F8FAFE", borderRadius:10, padding:14 }}>
            <div style={{ fontSize:13, fontWeight:700, color:COLOR_OC, marginBottom:10 }}>👷 Equipo / Personal</div>
            <div style={{ display:"flex", gap:8, marginBottom:10 }}>
              <input style={{...inp, flex:1}} value={nuevoMiembro} onChange={e=>setNuevoMiembro(e.target.value)} onKeyDown={e=>e.key==="Enter"&&agregarMiembro()} placeholder="Nombre del integrante o cuadrilla" />
              <button onClick={agregarMiembro} style={{ padding:"0 18px", borderRadius:8, border:"none", background:COLOR_OC, color:"#FFF", fontSize:14, fontWeight:600, cursor:"pointer" }}>+</button>
            </div>
            {equipo.length > 0 && (
              <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                {equipo.map((m,i) => (
                  <span key={i} style={{ background:BG_OC, color:COLOR_OC, border:`1px solid ${COLOR_OC}33`, borderRadius:20, padding:"3px 12px", fontSize:12, display:"flex", alignItems:"center", gap:6 }}>
                    {m}
                    <button onClick={()=>setEquipo(e=>e.filter((_,j)=>j!==i))} style={{ background:"none", border:"none", cursor:"pointer", color:COLOR_OC, fontSize:14, lineHeight:1 }}>×</button>
                  </span>
                ))}
              </div>
            )}
          </div>
          {/* Servicios incluidos */}
          <div style={{ background:"#F8FAFE", borderRadius:10, padding:14 }}>
            <div style={{ fontSize:13, fontWeight:700, color:COLOR_OC, marginBottom:10 }}>🔧 Servicios incluidos en este operativo</div>
            <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
              {serviciosOpts.map(s => (
                <button key={s} onClick={()=>toggleServicio(s)} style={{
                  padding:"6px 14px", borderRadius:20, fontSize:12, fontWeight:600, cursor:"pointer",
                  background:servicios.includes(s)?COLOR_OC:"#FFF",
                  color:servicios.includes(s)?"#FFF":"#555",
                  border:servicios.includes(s)?`2px solid ${COLOR_OC}`:"1px solid #DDD"
                }}>{s}</button>
              ))}
            </div>
          </div>
          {/* Georref */}
          <div style={{ background:"#F0F7FF", borderRadius:10, padding:14, border:"1px solid #BBDEFB" }}>
            <h3 style={{ margin:"0 0 8px", fontSize:13, fontWeight:700, color:C.azul }}>📍 Georreferencia <span style={{ fontWeight:400, color:"#888", fontSize:11 }}>(opcional)</span></h3>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
              <Field label="Latitud"><input style={{...inp, fontFamily:"monospace"}} value={form.latitud} onChange={e=>set("latitud",e.target.value)} placeholder="-33.0458" type="number" step="any" /></Field>
              <Field label="Longitud"><input style={{...inp, fontFamily:"monospace"}} value={form.longitud} onChange={e=>set("longitud",e.target.value)} placeholder="-71.6197" type="number" step="any" /></Field>
            </div>
          </div>
          <MultiFotoUploader label="📷 Fotos ANTES del operativo — máx 5" fotos={fotosAntes} setFotos={setFotosAntes} />
          <Field label="Observaciones">
            <textarea style={{...inp, minHeight:60, resize:"vertical"}} value={form.observaciones} onChange={e=>set("observaciones",e.target.value)} placeholder="Notas adicionales, condiciones especiales..." />
          </Field>
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end" }}>
            <button onClick={onClose} style={{ padding:"9px 22px", borderRadius:8, border:"1px solid #DDD", background:"#FFF", fontSize:13, cursor:"pointer" }}>Cancelar</button>
            <button onClick={handleGuardar} disabled={guardando} style={{ padding:"9px 24px", borderRadius:8, border:"none", background:guardando?"#888":COLOR_OC, color:"#FFF", fontSize:13, fontWeight:700, cursor:guardando?"not-allowed":"pointer" }}>
              {guardando ? "⏳ Guardando..." : "✅ Crear Operativo Central"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
function ModalEditarOperativoCentral({ operativo, onClose, onGuardar }) {
  const [form, setForm] = useState({
    titulo: operativo.titulo || "",
    descripcion: operativo.descripcion || "",
    tipo_operativo: operativo.tipo_operativo || "general",
    departamento: operativo.departamento || "",
    responsable_principal: operativo.responsable_principal || "",
    prioridad: operativo.prioridad || "normal",
    sector: operativo.sector || "",
    fecha_programada: operativo.fecha_programada
      ? operativo.fecha_programada.split("/").reverse().join("-")
      : new Date().toISOString().split("T")[0],
    latitud: operativo.latitud || "",
    longitud: operativo.longitud || "",
    observaciones: operativo.observaciones || "",
  });
  const [equipo, setEquipo] = useState(operativo.equipo || []);
  const [nuevoMiembro, setNuevoMiembro] = useState("");
  const [servicios, setServicios] = useState(operativo.servicios_incluidos || []);
  const [fotosAntes, setFotosAntes] = useState(operativo.fotos_antes || []);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const set = (k,v) => setForm(f=>({...f,[k]:v}));
  const toggleServicio = (s) => setServicios(prev => prev.includes(s) ? prev.filter(x=>x!==s) : [...prev,s]);
  const agregarMiembro = () => { if (nuevoMiembro.trim()) { setEquipo(e=>[...e,nuevoMiembro.trim()]); setNuevoMiembro(""); } };
  const handleGuardar = async () => {
    if (!form.titulo.trim()) { setError("El título es obligatorio"); return; }
    setGuardando(true);
    try {
      const lat = form.latitud && !isNaN(parseFloat(form.latitud)) ? parseFloat(form.latitud) : null;
      const lon = form.longitud && !isNaN(parseFloat(form.longitud)) ? parseFloat(form.longitud) : null;
      const res = await fetch(`${API_URL}/api/operativos-centrales/${operativo.id}/editar`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ ...form, latitud:lat, longitud:lon, equipo, servicios_incluidos:servicios, fotos_antes:fotosAntes })
      });
      const data = await res.json();
      if (res.ok) { alert("✅ Operativo actualizado correctamente"); onGuardar(); }
      else setError(data.detail||"Error al guardar");
    } catch { setError("Error de conexión"); }
    setGuardando(false);
  };
  const serviciosOpts = ["🗑️ Bateas","🌿 Desmalezado","🛤️ Arreglo Caminos","💡 Iluminación","🌳 Áreas Verdes","🧹 Limpieza","🚧 Pavimentación","🔧 Mantención","🚒 Emergencia","📋 Otro"];
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(0,0,0,0.6)", zIndex:3000, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div style={{ background:"#FFF", borderRadius:16, width:"100%", maxWidth:680, maxHeight:"92vh", overflowY:"auto", boxShadow:"0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding:"18px 24px", background:COLOR_OC, borderRadius:"16px 16px 0 0", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <div>
            <h2 style={{ margin:0, color:"#FFF", fontSize:17, fontWeight:700 }}>✏️ Editar Operativo Central</h2>
            <p style={{ margin:"2px 0 0", color:"rgba(255,255,255,0.8)", fontSize:12 }}>Código: {operativo.codigo} — Modifica solo lo que necesitas corregir</p>
          </div>
          <button onClick={onClose} style={{ background:"rgba(255,255,255,0.2)", border:"none", color:"#FFF", width:32, height:32, borderRadius:"50%", cursor:"pointer", fontSize:18 }}>×</button>
        </div>
        <div style={{ padding:22, display:"flex", flexDirection:"column", gap:16 }}>
          {error && <div style={{ background:"#FFEBEE", border:"1px solid #FFCDD2", borderRadius:8, padding:"10px 14px", fontSize:13, color:C.rojo }}>{error}</div>}
          <SeccionForm titulo="📋 Identificación del Operativo" color={COLOR_OC}>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
              <div style={{ gridColumn:"1/-1" }}>
                <Field label="Título del Operativo" required>
                  <input style={inp} value={form.titulo} onChange={e=>set("titulo",e.target.value)} />
                </Field>
              </div>
              <Field label="Tipo de Operativo">
                <select style={inp} value={form.tipo_operativo} onChange={e=>set("tipo_operativo",e.target.value)}>
                  {["general","bateas","desmalezado","arreglo_caminos","limpieza","pavimentación","iluminación","areas_verdes","emergencia","otro"].map(t=><option key={t} value={t}>{t.charAt(0).toUpperCase()+t.slice(1).replace("_"," ")}</option>)}
                </select>
              </Field>
              <Field label="Prioridad">
                <select style={inp} value={form.prioridad} onChange={e=>set("prioridad",e.target.value)}>
                  <option value="normal">Normal</option>
                  <option value="alta">Alta</option>
                  <option value="urgente">Urgente</option>
                </select>
              </Field>
              <Field label="Departamento / Dirección">
                <input style={inp} value={form.departamento} onChange={e=>set("departamento",e.target.value)} />
              </Field>
              <Field label="Responsable Principal">
                <input style={inp} value={form.responsable_principal} onChange={e=>set("responsable_principal",e.target.value)} />
              </Field>
              <Field label="Sector / Área">
                <input style={inp} value={form.sector} onChange={e=>set("sector",e.target.value)} />
              </Field>
              <Field label="Fecha Programada">
                <input style={inp} type="date" value={form.fecha_programada} onChange={e=>set("fecha_programada",e.target.value)} />
              </Field>
              <div style={{ gridColumn:"1/-1" }}>
                <Field label="Descripción">
                  <textarea style={{...inp, minHeight:70, resize:"vertical"}} value={form.descripcion} onChange={e=>set("descripcion",e.target.value)} />
                </Field>
              </div>
            </div>
          </SeccionForm>
          {/* Equipo */}
          <div style={{ background:"#F8FAFE", borderRadius:10, padding:14 }}>
            <div style={{ fontSize:13, fontWeight:700, color:COLOR_OC, marginBottom:10 }}>👷 Equipo / Personal</div>
            <div style={{ display:"flex", gap:8, marginBottom:10 }}>
              <input style={{...inp, flex:1}} value={nuevoMiembro} onChange={e=>setNuevoMiembro(e.target.value)} onKeyDown={e=>e.key==="Enter"&&agregarMiembro()} placeholder="Nombre del integrante o cuadrilla" />
              <button onClick={agregarMiembro} style={{ padding:"0 18px", borderRadius:8, border:"none", background:COLOR_OC, color:"#FFF", fontSize:14, fontWeight:600, cursor:"pointer" }}>+</button>
            </div>
            {equipo.length > 0 && (
              <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                {equipo.map((m,i) => (
                  <span key={i} style={{ background:BG_OC, color:COLOR_OC, border:`1px solid ${COLOR_OC}33`, borderRadius:20, padding:"3px 12px", fontSize:12, display:"flex", alignItems:"center", gap:6 }}>
                    {m}
                    <button onClick={()=>setEquipo(e=>e.filter((_,j)=>j!==i))} style={{ background:"none", border:"none", cursor:"pointer", color:COLOR_OC, fontSize:14, lineHeight:1 }}>×</button>
                  </span>
                ))}
              </div>
            )}
          </div>
          {/* Servicios */}
          <div style={{ background:"#F8FAFE", borderRadius:10, padding:14 }}>
            <div style={{ fontSize:13, fontWeight:700, color:COLOR_OC, marginBottom:10 }}>🔧 Servicios incluidos</div>
            <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
              {serviciosOpts.map(s => (
                <button key={s} onClick={()=>toggleServicio(s)} style={{
                  padding:"6px 14px", borderRadius:20, fontSize:12, fontWeight:600, cursor:"pointer",
                  background:servicios.includes(s)?COLOR_OC:"#FFF",
                  color:servicios.includes(s)?"#FFF":"#555",
                  border:servicios.includes(s)?`2px solid ${COLOR_OC}`:"1px solid #DDD"
                }}>{s}</button>
              ))}
            </div>
          </div>
          {/* Georref */}
          <div style={{ background:"#F0F7FF", borderRadius:10, padding:14, border:"1px solid #BBDEFB" }}>
            <h3 style={{ margin:"0 0 8px", fontSize:13, fontWeight:700, color:C.azul }}>📍 Georreferencia <span style={{ fontWeight:400, color:"#888", fontSize:11 }}>(opcional)</span></h3>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
              <Field label="Latitud"><input style={{...inp, fontFamily:"monospace"}} value={form.latitud} onChange={e=>set("latitud",e.target.value)} type="number" step="any" /></Field>
              <Field label="Longitud"><input style={{...inp, fontFamily:"monospace"}} value={form.longitud} onChange={e=>set("longitud",e.target.value)} type="number" step="any" /></Field>
            </div>
          </div>
          <MultiFotoUploader label="📷 Fotos ANTES — editar o agregar (máx 5)" fotos={fotosAntes} setFotos={setFotosAntes} />
          <Field label="Observaciones">
            <textarea style={{...inp, minHeight:60, resize:"vertical"}} value={form.observaciones} onChange={e=>set("observaciones",e.target.value)} />
          </Field>
          <div style={{ background:"#FFF3E0", border:"1px solid #FFE0B2", borderRadius:8, padding:"10px 14px", fontSize:12, color:C.naranja }}>
            ⚠️ Solo se actualizarán los campos que modifiques. El código, estado y fecha de creación no cambian.
          </div>
          <div style={{ display:"flex", gap:10, justifyContent:"flex-end" }}>
            <button onClick={onClose} style={{ padding:"9px 22px", borderRadius:8, border:"1px solid #DDD", background:"#FFF", fontSize:13, cursor:"pointer" }}>Cancelar</button>
            <button onClick={handleGuardar} disabled={guardando} style={{ padding:"9px 24px", borderRadius:8, border:"none", background:guardando?"#888":COLOR_OC, color:"#FFF", fontSize:13, fontWeight:700, cursor:guardando?"not-allowed":"pointer" }}>
              {guardando ? "⏳ Guardando..." : "✅ Guardar Cambios"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
function ViewOperativoCentral({ operativos, loading, onRecargar }) {
  const [modalNuevo, setModalNuevo] = useState(false);
  const [modalAsignarId, setModalAsignarId] = useState(null);
  const [modalCerrarId, setModalCerrarId] = useState(null);
  const [editando, setEditando] = useState(null);
  const pc = { urgente:C.rojo, alta:C.naranja, normal:C.verde };
  const handleAsignar = async (fechaInicio, diasUso, responsable) => {
    try {
      const res = await fetch(`${API_URL}/api/operativos-centrales/${modalAsignarId}/asignar`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ fecha_inicio:fechaInicio, dias_uso:diasUso, responsable_principal:responsable, equipo:[] })
      });
      const data = await res.json();
      if (res.ok) { alert(`✅ ${data.mensaje}`); setModalAsignarId(null); onRecargar(); }
      else alert("❌ "+(data.detail||"Error"));
    } catch { alert("❌ Error de conexión"); }
  };
  const handleCerrar = async (fotos_despues, observaciones) => {
    try {
      const res = await fetch(`${API_URL}/api/operativos-centrales/${modalCerrarId}/cerrar`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ fotos_despues, observaciones_cierre:observaciones })
      });
      const data = await res.json();
      if (res.ok) { alert("✅ Operativo Central cerrado"); setModalCerrarId(null); onRecargar(); }
      else alert("❌ "+(data.detail||"Error"));
    } catch { alert("❌ Error de conexión"); }
  };
  const estadoColor = { planificado:C.azul, en_ejecucion:C.naranja, completado:C.verde };
  const estadoBg = { planificado:C.azulS, en_ejecucion:C.naranjaS, completado:C.verdeS };
  return (
    <div style={{ padding:28 }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
        <h1 style={{ margin:0, fontSize:22, fontWeight:700, color:"#1A2A3A" }}>🏛️ Operativos Centrales</h1>
        <button onClick={()=>setModalNuevo(true)} style={{ background:COLOR_OC, color:"#FFF", border:"none", borderRadius:8, padding:"10px 18px", fontSize:13, fontWeight:600, cursor:"pointer" }}>
          + Nuevo Operativo Central
        </button>
      </div>
      <p style={{ margin:"0 0 20px", color:"#666", fontSize:14 }}>
        Operativos mayores ejecutados desde la Dirección de Operaciones o la Municipalidad — bateas, desmalezados, caminos, limpieza, emergencias y más.
      </p>
      {loading ? <div style={{ textAlign:"center", padding:40, color:"#888" }}>⏳ Cargando...</div> :
        operativos.length === 0 ? (
          <div style={{ textAlign:"center", padding:60, background:"#F8F8F8", borderRadius:12, color:"#888" }}>
            <div style={{ fontSize:48, marginBottom:12 }}>🏛️</div>
            <div style={{ fontSize:16, fontWeight:600 }}>Sin operativos centrales registrados</div>
            <div style={{ fontSize:13, marginTop:6 }}>Registra aquí los operativos municipales mayores que no quedaban en ningún otro módulo.</div>
          </div>
        ) : (
          <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
            {operativos.map(op => (
              <div key={op.id} style={{ background:"#FFF", border: op.tipo_operativo==="emergencia" ? "2px solid #C62828" : "1px solid #E0E0E0", borderLeft:`5px solid ${op.tipo_operativo==="emergencia"?"#C62828":(estadoColor[op.estado]||COLOR_OC)}`, borderRadius:12, padding:"18px 22px" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:16 }}>
                  <div style={{ flex:1 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:6 }}>
                      <span style={{ fontWeight:700, color:COLOR_OC, fontFamily:"monospace", fontSize:13 }}>{op.codigo}</span>
                      {op.tipo_operativo==="emergencia" && <EmergenciaBadge small />}
                      <span style={{ background:estadoBg[op.estado]||BG_OC, color:estadoColor[op.estado]||COLOR_OC, border:`1px solid ${estadoColor[op.estado]||COLOR_OC}33`, borderRadius:20, padding:"2px 10px", fontSize:11, fontWeight:600 }}>
                        {op.estado?.replace("_"," ").toUpperCase()}
                      </span>
                      <span style={{ background:pc[op.prioridad]+"22", color:pc[op.prioridad], border:`1px solid ${pc[op.prioridad]}33`, borderRadius:20, padding:"2px 10px", fontSize:11, fontWeight:600 }}>
                        {op.prioridad}
                      </span>
                    </div>
                    <div style={{ fontSize:16, fontWeight:700, marginBottom:4 }}>{op.titulo}</div>
                    <div style={{ fontSize:13, color:"#555", marginBottom:6 }}>{op.descripcion}</div>
                    <div style={{ display:"flex", flexWrap:"wrap", gap:16, fontSize:12, color:"#888" }}>
                      {op.departamento && <span>🏢 {op.departamento}</span>}
                      {op.responsable_principal && <span>👤 {op.responsable_principal}</span>}
                      {op.sector && <span>📍 {op.sector}</span>}
                      {op.fecha_programada && <span>📅 {op.fecha_programada}</span>}
                      {op.fecha_inicio && <span>▶️ {op.fecha_inicio} → {op.fecha_termino||"..."}</span>}
                    </div>
                    {op.servicios_incluidos?.length > 0 && (
                      <div style={{ marginTop:8, display:"flex", flexWrap:"wrap", gap:6 }}>
                        {op.servicios_incluidos.map((s,i)=>(
                          <span key={i} style={{ background:BG_OC, color:COLOR_OC, borderRadius:20, padding:"2px 10px", fontSize:11 }}>{s}</span>
                        ))}
                      </div>
                    )}
                    {op.equipo?.length > 0 && (
                      <div style={{ marginTop:6, fontSize:12, color:"#666" }}>
                        👷 {op.equipo.join(", ")}
                      </div>
                    )}
                    {/* Fotos miniatura */}
                    {(op.fotos_antes?.length > 0 || op.fotos_despues?.length > 0) && (
                      <div style={{ marginTop:8, display:"flex", gap:6 }}>
                        {op.fotos_antes?.slice(0,3).map((url,i)=>(
                          <a key={i} href={url} target="_blank" rel="noreferrer">
                            <img src={url} alt="antes" style={{ width:36,height:36,objectFit:"cover",borderRadius:6,border:"2px solid #DDD" }} />
                          </a>
                        ))}
                        {op.fotos_despues?.slice(0,3).map((url,i)=>(
                          <a key={i} href={url} target="_blank" rel="noreferrer">
                            <img src={url} alt="después" style={{ width:36,height:36,objectFit:"cover",borderRadius:6,border:`2px solid ${C.verde}` }} />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                  <div style={{ display:"flex", flexDirection:"column", gap:6, minWidth:110 }}>
                    {op.estado==="planificado" && (
                      <button onClick={()=>setModalAsignarId(op.id)} style={{ padding:"7px 14px", borderRadius:8, border:"none", background:COLOR_OC, color:"#FFF", fontSize:12, fontWeight:600, cursor:"pointer" }}>
                        ▶️ Asignar
                      </button>
                    )}
                    {op.estado==="en_ejecucion" && (
                      <button onClick={()=>setModalCerrarId(op.id)} style={{ padding:"7px 14px", borderRadius:8, border:"none", background:C.azul, color:"#FFF", fontSize:12, fontWeight:600, cursor:"pointer" }}>
                        📷 Cerrar
                      </button>
                    )}
                    <button onClick={()=>setEditando(op)} style={{ padding:"7px 14px", borderRadius:8, border:`1px solid ${COLOR_OC}`, background:"#FFF", color:COLOR_OC, fontSize:12, fontWeight:600, cursor:"pointer" }}>
                      ✏️ Editar
                    </button>
                    <button onClick={async ()=>{
                      if (!window.confirm(`¿Eliminar el operativo ${op.codigo} — "${op.titulo}"?\n\nEsto no se puede deshacer.`)) return;
                      const res = await fetch(`${API_URL}/api/operativos-centrales/${op.id}`,{method:"DELETE"});
                      const data = await res.json();
                      if (res.ok) { alert("✅ "+data.mensaje); onRecargar(); }
                      else alert("❌ "+(data.detail||"Error"));
                    }} style={{ padding:"7px 14px", borderRadius:8, border:`1px solid ${C.rojo}`, background:"#FFF", color:C.rojo, fontSize:12, fontWeight:600, cursor:"pointer" }}>
                      🗑️ Eliminar
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      }
      {modalNuevo && <ModalNuevoOperativoCentral onClose={()=>setModalNuevo(false)} onGuardar={()=>{ setModalNuevo(false); onRecargar(); }} />}
      {modalAsignarId && <ModalAsignarServicio titulo="🏛️ Asignar Operativo Central" color={COLOR_OC} onClose={()=>setModalAsignarId(null)} onConfirmar={handleAsignar} />}
      {modalCerrarId && <ModalCierre titulo="🏛️ Cerrar Operativo Central" color={COLOR_OC} onClose={()=>setModalCerrarId(null)} onConfirmar={handleCerrar} />}
      {editando && <ModalEditarOperativoCentral operativo={editando} onClose={()=>setEditando(null)} onGuardar={()=>{ setEditando(null); onRecargar(); }} />}
    </div>
  );
}
// ═══════════════════════════════════════════════════════════════════════════════
// GENERADOR DE REPORTES PDF (abre ventana nueva con HTML imprimible)
// ═══════════════════════════════════════════════════════════════════════════════
function generarHTMLReporte(tipo, datos) {
  const hoy = new Date().toLocaleDateString("es-CL", { weekday:"long", year:"numeric", month:"long", day:"numeric" });
  const horaGen = new Date().toLocaleTimeString("es-CL");
  const esEmergencia = !!datos.es_emergencia || datos.tipo_operativo === "emergencia";
  const cfg = {
    batea:            { color: esEmergencia?"#C62828":"#1565C0", bg: esEmergencia?"#FFEBEE":"#E3F2FD", emoji: esEmergencia?"🚨":"🗑️", titulo:"Asignación de Batea Comunitaria" },
    desmalezado:      { color: esEmergencia?"#C62828":"#2E7D32", bg: esEmergencia?"#FFEBEE":"#E8F5E9", emoji: esEmergencia?"🚨":"🌿", titulo:"Operativo de Desmalezado" },
    camino:           { color: esEmergencia?"#C62828":"#E65100", bg: esEmergencia?"#FFEBEE":"#FFF3E0", emoji: esEmergencia?"🚨":"🛤️", titulo:"Arreglo de Camino" },
    operativo:        { color:"#6A1B9A", bg:"#F3E5F5", emoji:"🔧", titulo:"Operativo Conjunto Batea + Desmalezado" },
    operativo_central:{ color: esEmergencia?"#C62828":"#1B5E20", bg: esEmergencia?"#FFEBEE":"#E8F5E9", emoji: esEmergencia?"🚨":"🏛️", titulo:"Operativo Central Municipal" },
    visita:           { color: esEmergencia?"#C62828":"#6A1B9A", bg: esEmergencia?"#FFEBEE":"#F3E5F5", emoji: esEmergencia?"🚨":"🧭", titulo:"Visita Técnica — Inspección en Terreno" },
  }[tipo] || { color:"#1565C0", bg:"#E3F2FD", emoji:"📄", titulo:"Informe" };
  const renderFotos = (fotos, label) => {
    if (!fotos || fotos.length === 0)
      return `<div style="padding:16px;background:#F5F5F5;border-radius:8px;text-align:center;color:#999;font-size:13px;">Sin fotos registradas</div>`;
    const cols = Math.min(fotos.length, 3);
    return `<div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:10px;margin-top:8px;">
      ${fotos.map((url, i) => `<div style="position:relative;">
        <img src="${url}" style="width:100%;height:160px;object-fit:cover;border-radius:8px;border:2px solid #DDD;" onerror="this.style.display='none'" />
        <div style="position:absolute;bottom:4px;left:4px;background:rgba(0,0,0,0.6);color:#FFF;font-size:10px;padding:2px 6px;border-radius:4px;">${label} ${i+1}</div>
      </div>`).join("")}
    </div>`;
  };
  const lat = datos.latitud || datos.centroide_lat || 0;
  const lon = datos.longitud || datos.centroide_lon || 0;
  // Mapa estático OSM — imagen fija, funciona en correos y PDFs
  const zoom = 16;
  const mapaEstatico = lat
    ? `https://staticmap.openstreetmap.de/staticmap.php?center=${lat},${lon}&zoom=${zoom}&size=760x280&markers=${lat},${lon},red-pushpin`
    : null;
  // Nombre del archivo PDF
  const nombreArchivo = `BateaControl_${datos.folio||datos.codigo||"informe"}_${new Date().toLocaleDateString("es-CL").replace(/\//g,"-")}.pdf`;
  const filaEmergencia = `<div class="dato" style="grid-column:1/-1;background:${esEmergencia?"#FFEBEE":"#F8F8F8"};border-left:3px solid ${esEmergencia?"#C62828":cfg.color}"><div class="dato-label">Tipo de Solicitud</div><div class="dato-valor" style="color:${esEmergencia?"#C62828":"#1a1a1a"}">${esEmergencia?"🚨 EMERGENCIA — Prioridad Inmediata":"Normal"}</div></div>`;
  const datosPrincipales = tipo === "batea" ? `
    <div class="dato"><div class="dato-label">Vecino Solicitante</div><div class="dato-valor">${datos.nombre_vecino||"—"}</div></div>
    <div class="dato"><div class="dato-label">RUT</div><div class="dato-valor">${datos.rut||"—"}</div></div>
    <div class="dato"><div class="dato-label">Dirección</div><div class="dato-valor">${datos.direccion||"—"}</div></div>
    <div class="dato"><div class="dato-label">Teléfono</div><div class="dato-valor">${datos.telefono||"—"}</div></div>
    <div class="dato"><div class="dato-label">Número de Batea</div><div class="dato-valor">${datos.numero_batea||"—"}</div></div>
    <div class="dato"><div class="dato-label">Fecha Solicitud</div><div class="dato-valor">${datos.fecha_solicitud||"—"}</div></div>
    ${filaEmergencia}
  ` : tipo === "desmalezado" ? `
    <div class="dato"><div class="dato-label">Solicitante / Referencia</div><div class="dato-valor">${datos.nombre_solicitante||"Registro interno"}</div></div>
    <div class="dato"><div class="dato-label">Tipo</div><div class="dato-valor">${datos.es_recordatorio?"📝 Recordatorio interno":"👤 Solicitud vecinal"}</div></div>
    <div class="dato"><div class="dato-label">Dirección</div><div class="dato-valor">${datos.direccion||"—"}</div></div>
    <div class="dato"><div class="dato-label">Descripción</div><div class="dato-valor">${datos.descripcion||"—"}</div></div>
    <div class="dato"><div class="dato-label">Responsable</div><div class="dato-valor">${datos.responsable||"—"}</div></div>
    <div class="dato"><div class="dato-label">Fecha Solicitud</div><div class="dato-valor">${datos.fecha_solicitud||"—"}</div></div>
    ${filaEmergencia}
  ` : tipo === "camino" ? `
    <div class="dato"><div class="dato-label">Solicitante / Referencia</div><div class="dato-valor">${datos.nombre_solicitante||"Registro interno"}</div></div>
    <div class="dato"><div class="dato-label">Tipo de Vía</div><div class="dato-valor">${datos.tipo_camino||"—"}</div></div>
    <div class="dato"><div class="dato-label">Dirección</div><div class="dato-valor">${datos.direccion||"—"}</div></div>
    <div class="dato"><div class="dato-label">Problema Reportado</div><div class="dato-valor">${datos.descripcion_problema||"—"}</div></div>
    <div class="dato"><div class="dato-label">Prioridad</div><div class="dato-valor">${(datos.prioridad||"normal").toUpperCase()}</div></div>
    <div class="dato"><div class="dato-label">Responsable</div><div class="dato-valor">${datos.responsable||"—"}</div></div>
    ${filaEmergencia}
  ` : tipo === "operativo_central" ? `
    <div class="dato"><div class="dato-label">Código</div><div class="dato-valor">${datos.codigo||"—"}</div></div>
    <div class="dato"><div class="dato-label">Tipo de Operativo</div><div class="dato-valor">${datos.tipo_operativo||"—"}</div></div>
    <div class="dato"><div class="dato-label">Departamento</div><div class="dato-valor">${datos.departamento||"—"}</div></div>
    <div class="dato"><div class="dato-label">Responsable Principal</div><div class="dato-valor">${datos.responsable_principal||"—"}</div></div>
    <div class="dato"><div class="dato-label">Sector / Área</div><div class="dato-valor">${datos.sector||"—"}</div></div>
    <div class="dato"><div class="dato-label">Prioridad</div><div class="dato-valor">${(datos.prioridad||"normal").toUpperCase()}</div></div>
    ${datos.equipo?.length>0?`<div class="dato" style="grid-column:1/-1"><div class="dato-label">Equipo / Personal</div><div class="dato-valor">${datos.equipo.join(", ")}</div></div>`:""}
    ${datos.servicios_incluidos?.length>0?`<div class="dato" style="grid-column:1/-1"><div class="dato-label">Servicios Incluidos</div><div class="dato-valor">${datos.servicios_incluidos.join(" · ")}</div></div>`:""}
  ` : tipo === "visita" ? `
    <div class="dato"><div class="dato-label">Vecino</div><div class="dato-valor">${datos.nombre_vecino||"—"}</div></div>
    <div class="dato"><div class="dato-label">RUT</div><div class="dato-valor">${datos.rut||"—"}</div></div>
    <div class="dato"><div class="dato-label">Dirección</div><div class="dato-valor">${datos.direccion||"—"}</div></div>
    <div class="dato"><div class="dato-label">Teléfono</div><div class="dato-valor">${datos.telefono||"—"}</div></div>
    <div class="dato"><div class="dato-label">Responsable de la visita</div><div class="dato-valor">${datos.responsable||"—"}</div></div>
    <div class="dato"><div class="dato-label">Fecha Solicitud</div><div class="dato-valor">${datos.fecha_solicitud||"—"}</div></div>
    <div class="dato" style="grid-column:1/-1"><div class="dato-label">¿Qué está solicitando el vecino?</div><div class="dato-valor">${datos.motivo||"—"}</div></div>
    ${filaEmergencia}
  ` : `
    <div class="dato"><div class="dato-label">Código Operativo</div><div class="dato-valor">${datos.codigo||"—"}</div></div>
    <div class="dato"><div class="dato-label">Batea Asignada</div><div class="dato-valor">${datos.numero_batea||"—"}</div></div>
    <div class="dato"><div class="dato-label">Vecino (Batea)</div><div class="dato-valor">${datos.nombre_vecino||"—"}</div></div>
    <div class="dato"><div class="dato-label">Dirección Batea</div><div class="dato-valor">${datos.direccion_batea||"—"}</div></div>
    <div class="dato"><div class="dato-label">Dirección Desmalezado</div><div class="dato-valor">${datos.direccion_desmalezado||"—"}</div></div>
    <div class="dato"><div class="dato-label">Responsable</div><div class="dato-valor">${datos.responsable||"—"}</div></div>
  `;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Informe — ${datos.folio||datos.codigo||""}</title>
<script src="https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js"></script>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#1a1a1a;background:#FFF}
.page{max-width:800px;margin:0 auto;padding:32px}
.header{border-bottom:4px solid ${cfg.color};padding-bottom:20px;margin-bottom:24px;display:flex;justify-content:space-between;align-items:flex-start}
.municipio{font-size:11px;color:#888;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px}
.titulo{font-size:22px;font-weight:bold;color:${cfg.color}}
.subtitulo{font-size:13px;color:#555;margin-top:4px}
.badge{background:${cfg.color};color:#FFF;padding:8px 18px;border-radius:8px;font-size:16px;font-weight:bold;text-align:center}
.seccion{margin-bottom:24px}
.sec-titulo{font-size:12px;font-weight:bold;color:${cfg.color};border-bottom:2px solid ${cfg.color};padding-bottom:5px;margin-bottom:14px;text-transform:uppercase;letter-spacing:.5px}
.grid-2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.grid-3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px}
.dato{padding:10px 14px;background:#F8F8F8;border-radius:8px;border-left:3px solid ${cfg.color}}
.dato-label{font-size:10px;color:#888;text-transform:uppercase;letter-spacing:.5px;margin-bottom:3px}
.dato-valor{font-size:14px;font-weight:bold;color:#1a1a1a}
.fechas-box{background:${cfg.bg};border:1px solid ${cfg.color}33;border-radius:10px;padding:16px}
.fecha-item{background:#FFF;border-radius:8px;padding:12px;text-align:center}
.fecha-label{font-size:10px;color:#888;text-transform:uppercase;margin-bottom:4px}
.fecha-valor{font-size:15px;font-weight:bold;color:${cfg.color}}
.mapa-img{width:100%;height:280px;object-fit:cover;border-radius:10px;border:2px solid #DDD;display:block}
.mapa-caption{font-size:11px;color:#888;text-align:center;margin-top:6px}
.estado-badge{display:inline-block;padding:4px 12px;border-radius:20px;font-size:12px;font-weight:bold;background:${cfg.bg};color:${cfg.color};border:1px solid ${cfg.color}44}
.firma-sec{margin-top:40px;display:grid;grid-template-columns:1fr 1fr;gap:60px}
.firma{border-top:1px solid #333;padding-top:8px;text-align:center;font-size:12px;color:#555}
.footer{margin-top:32px;padding-top:16px;border-top:1px solid #DDD;display:flex;justify-content:space-between;font-size:10px;color:#999}
.btn-bar{margin-bottom:20px;display:flex;gap:10px;justify-content:flex-end;align-items:center}
.btn-pdf{padding:11px 24px;background:${cfg.color};color:#FFF;border:none;border-radius:8px;font-size:14px;font-weight:bold;cursor:pointer;display:flex;align-items:center;gap:8px}
.btn-close{padding:11px 20px;background:#F5F5F5;color:#555;border:1px solid #DDD;border-radius:8px;font-size:14px;cursor:pointer}
.btn-pdf:disabled{background:#AAA;cursor:not-allowed}
@media print{.btn-bar{display:none}body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
</style></head><body><div class="page">
<div class="btn-bar">
  <span id="estado-btn" style="font-size:12px;color:#888"></span>
  <button class="btn-pdf" id="btn-pdf" onclick="descargarPDF()">⬇️ Descargar PDF</button>
  <button class="btn-close" onclick="window.close()">✕ Cerrar</button>
</div>
<div id="contenido-pdf">
<div class="header">
  <div>
    <div class="municipio">BateaControl — Sistema Municipal de Gestión Territorial</div>
    <div class="titulo">${cfg.emoji} ${cfg.titulo}${esEmergencia?" — EMERGENCIA":""}</div>
    <div class="subtitulo">Informe Oficial — ${hoy} a las ${horaGen}</div>
  </div>
  <div><div class="badge">${datos.folio||datos.codigo||"—"}</div></div>
</div>
<div class="seccion"><span class="estado-badge">Estado: ${(datos.estado||"").toUpperCase()}</span></div>
<div class="seccion">
  <div class="sec-titulo">📋 Datos del Registro</div>
  <div class="grid-2">${datosPrincipales}</div>
</div>
${(datos.fecha_inicio||datos.fecha_asignacion||datos.fecha_visita) ? `
<div class="seccion">
  <div class="sec-titulo">📅 Planificación Temporal</div>
  <div class="fechas-box">
    <div class="grid-3">
      <div class="fecha-item"><div class="fecha-label">${tipo==="visita"?"Fecha de Visita":"Fecha Inicio"}</div><div class="fecha-valor">${datos.fecha_inicio||datos.fecha_asignacion||datos.fecha_visita||"—"}</div></div>
      <div class="fecha-item"><div class="fecha-label">Duración</div><div class="fecha-valor">${datos.dias_uso?datos.dias_uso+" días":"—"}</div></div>
      <div class="fecha-item"><div class="fecha-label">Fecha Término</div><div class="fecha-valor">${datos.fecha_termino||"—"}</div></div>
    </div>
  </div>
</div>` : ""}
${mapaEstatico ? `
<div class="seccion">
  <div class="sec-titulo">📍 Georreferencia</div>
  <div class="grid-2" style="margin-bottom:12px">
    <div class="dato"><div class="dato-label">Latitud</div><div class="dato-valor" style="font-family:monospace">${parseFloat(lat).toFixed(6)}</div></div>
    <div class="dato"><div class="dato-label">Longitud</div><div class="dato-valor" style="font-family:monospace">${parseFloat(lon).toFixed(6)}</div></div>
  </div>
  <img class="mapa-img" src="${mapaEstatico}" alt="Mapa de ubicación" crossorigin="anonymous" onerror="this.src='';this.alt='Mapa no disponible';this.style.height='60px';this.style.background='#F5F5F5'" />
  <div class="mapa-caption">📌 Ubicación georreferenciada — ${parseFloat(lat).toFixed(5)}, ${parseFloat(lon).toFixed(5)} — OpenStreetMap</div>
</div>` : ""}
${tipo !== "visita" ? `
<div class="seccion">
  <div class="sec-titulo">📷 Fotografías — Estado ANTES</div>
  ${renderFotos(datos.fotos_antes, "ANTES")}
</div>` : ""}
<div class="seccion">
  <div class="sec-titulo">${tipo==="visita"?"📷 Fotografías de la Visita":"📷 Fotografías — Estado DESPUÉS"}</div>
  ${datos.estado === "completado"
    ? renderFotos(datos.fotos_despues, tipo==="visita"?"VISITA":"DESPUÉS")
    : `<div style="padding:16px;background:#FFF3E0;border-radius:8px;text-align:center;color:#E65100;font-size:13px;border:1px solid #FFE0B2">⏳ ${tipo==="visita"?"Visita pendiente de realizar":"Operativo pendiente de cierre"} — Las fotos se agregarán al completar.</div>`}
</div>
${(datos.observaciones||datos.observaciones_cierre) ? `
<div class="seccion">
  <div class="sec-titulo">📝 Observaciones</div>
  <div style="padding:14px;background:#F8F8F8;border-radius:8px;border-left:3px solid ${cfg.color};font-size:13px;line-height:1.6">${datos.observaciones||datos.observaciones_cierre}</div>
</div>` : ""}
<div class="firma-sec">
  <div class="firma"><div style="margin-bottom:40px"></div>Responsable del Operativo</div>
  <div class="firma"><div style="margin-bottom:40px"></div>Jefe de Servicio Municipal</div>
</div>
<div class="footer">
  <div>BateaControl — Sistema Municipal de Gestión Territorial</div>
  <div>Folio: ${datos.folio||datos.codigo||"—"} | Generado: ${hoy}</div>
</div>
</div><!-- fin contenido-pdf -->
<script>
function descargarPDF() {
  const btn = document.getElementById('btn-pdf');
  const estado = document.getElementById('estado-btn');
  btn.disabled = true;
  btn.textContent = '⏳ Generando PDF...';
  estado.textContent = 'Procesando imágenes y mapa...';
  const elemento = document.getElementById('contenido-pdf');
  const opciones = {
    margin: [10, 10, 10, 10],
    filename: '${nombreArchivo}',
    image: { type: 'jpeg', quality: 0.92 },
    html2canvas: {
      scale: 2,
      useCORS: true,
      allowTaint: false,
      logging: false
    },
    jsPDF: {
      unit: 'mm',
      format: 'a4',
      orientation: 'portrait'
    }
  };
  html2pdf().set(opciones).from(elemento).save()
    .then(() => {
      btn.disabled = false;
      btn.textContent = '⬇️ Descargar PDF';
      estado.textContent = '✅ PDF descargado correctamente';
      setTimeout(() => { estado.textContent = ''; }, 4000);
    })
    .catch(err => {
      btn.disabled = false;
      btn.textContent = '⬇️ Descargar PDF';
      estado.textContent = '❌ Error al generar PDF';
      console.error(err);
    });
}
</script>
</div></body></html>`;
}
function generarReporte(tipo, datos) {
  const html = generarHTMLReporte(tipo, datos);
  const ventana = window.open("", "_blank", "width=900,height=800,scrollbars=yes");
  if (ventana) { ventana.document.write(html); ventana.document.close(); }
}
// ── VISTA REPORTES ────────────────────────────────────────────────────────────
function ViewReportes({ solicitudes, desmalezados, caminos, operativos, operativosCentrales, visitas }) {
  const [filtro, setFiltro] = useState("todos");
  const bateasAsig = solicitudes.filter(s => s.numero_batea);
  const desAsig = desmalezados.filter(d => d.estado !== "pendiente");
  const camAsig = caminos.filter(c => c.estado !== "pendiente");
  const ocLista = operativosCentrales || [];
  const visAsig = (visitas||[]).filter(v => v.estado !== "pendiente");
  const total = bateasAsig.length + desAsig.length + camAsig.length + operativos.length + ocLista.length + visAsig.length;
  const ItemReporte = ({ emoji, folio, titulo, subtitulo, info, color, esEmergencia, onGenerar }) => (
    <div style={{ background:"#FFF", border: esEmergencia?"2px solid #C62828":"1px solid #E0E0E0", borderLeft:`4px solid ${esEmergencia?"#C62828":color}`, borderRadius:10, padding:"14px 18px", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
      <div style={{ flex:1 }}>
        <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:4 }}>
          <span style={{ fontSize:16 }}>{emoji}</span>
          <span style={{ fontWeight:700, color:esEmergencia?"#C62828":color, fontFamily:"monospace", fontSize:13 }}>{folio}</span>
          {esEmergencia && <EmergenciaBadge small />}
        </div>
        <div style={{ fontSize:13, fontWeight:500 }}>{titulo}</div>
        <div style={{ fontSize:12, color:"#666" }}>{subtitulo}</div>
        <div style={{ fontSize:11, color:"#888", marginTop:2 }}>{info}</div>
      </div>
      <button onClick={onGenerar} style={{ padding:"8px 18px", borderRadius:8, border:"none", background:esEmergencia?"#C62828":color, color:"#FFF", fontSize:13, fontWeight:600, cursor:"pointer", display:"flex", alignItems:"center", gap:6, whiteSpace:"nowrap", marginLeft:16 }}>
        📄 Generar PDF
      </button>
    </div>
  );
  return (
    <div style={{ padding:28 }}>
      <div style={{ marginBottom:24 }}>
        <h1 style={{ margin:0, fontSize:22, fontWeight:700, color:"#1A2A3A" }}>📄 Reportes e Informes</h1>
        <p style={{ margin:"4px 0 0", color:"#666", fontSize:14 }}>Genera informes PDF oficiales con fotos ANTES y DESPUÉS, mapa y datos completos</p>
      </div>
      <div style={{ display:"flex", gap:10, marginBottom:20, flexWrap:"wrap" }}>
        {[
          { id:"todos", label:"Todos", count:total },
          { id:"visitas", label:"🧭 Visitas", count:visAsig.length },
          { id:"bateas", label:"🗑️ Bateas", count:bateasAsig.length },
          { id:"desmalezados", label:"🌿 Desmalezados", count:desAsig.length },
          { id:"caminos", label:"🛤️ Caminos", count:camAsig.length },
          { id:"operativos", label:"🔧 Op. Conjuntos", count:operativos.length },
          { id:"op_central", label:"🏛️ Op. Central", count:ocLista.length },
        ].map(f => (
          <button key={f.id} onClick={()=>setFiltro(f.id)} style={{
            padding:"8px 16px", borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer",
            background:filtro===f.id ? "#1565C0" : "#FFF",
            color:filtro===f.id ? "#FFF" : "#555",
            border:filtro===f.id ? "2px solid #1565C0" : "1px solid #DDD",
          }}>
            {f.label} <span style={{ opacity:.7 }}>({f.count})</span>
          </button>
        ))}
      </div>
      <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
        {(filtro==="todos"||filtro==="visitas") && visAsig.map(v => (
          <ItemReporte key={v.id} emoji="🧭" folio={v.folio} titulo={v.nombre_vecino} subtitulo={v.direccion}
            info={`${v.fecha_visita?`Visita: ${v.fecha_visita}`:""}${v.responsable?` · 👷 ${v.responsable}`:""} · ${v.fecha_solicitud}`}
            color="#6A1B9A" esEmergencia={!!v.es_emergencia} onGenerar={()=>generarReporte("visita",v)} />
        ))}
        {(filtro==="todos"||filtro==="bateas") && bateasAsig.map(s => (
          <ItemReporte key={s.id} emoji="🗑️" folio={s.folio} titulo={s.nombre_vecino} subtitulo={s.direccion}
            info={`Batea: ${s.numero_batea||"—"} · ${s.fecha_solicitud}${s.fotos_antes?.length>0?` · 📷 ${s.fotos_antes.length} foto(s)`:""}`}
            color="#1565C0" esEmergencia={!!s.es_emergencia} onGenerar={()=>generarReporte("batea",s)} />
        ))}
        {(filtro==="todos"||filtro==="desmalezados") && desAsig.map(d => (
          <ItemReporte key={d.id} emoji="🌿" folio={d.folio} titulo={d.nombre_solicitante||"Registro interno"} subtitulo={d.direccion}
            info={`${d.fecha_inicio?`Inicio: ${d.fecha_inicio}`:""}${d.fecha_termino?` → ${d.fecha_termino}`:""}${d.dias_uso?` (${d.dias_uso}d)`:""} · 📷 ${(d.fotos_antes?.length||0)} antes / ${(d.fotos_despues?.length||0)} después`}
            color="#2E7D32" esEmergencia={!!d.es_emergencia} onGenerar={()=>generarReporte("desmalezado",d)} />
        ))}
        {(filtro==="todos"||filtro==="caminos") && camAsig.map(c => (
          <ItemReporte key={c.id} emoji="🛤️" folio={c.folio} titulo={`${c.nombre_solicitante||"Registro interno"} — ${c.tipo_camino}`} subtitulo={c.direccion}
            info={`${c.fecha_inicio?`Inicio: ${c.fecha_inicio}`:""}${c.fecha_termino?` → ${c.fecha_termino}`:""}${c.dias_uso?` (${c.dias_uso}d)`:""} · 📷 ${(c.fotos_antes?.length||0)} antes / ${(c.fotos_despues?.length||0)} después`}
            color="#E65100" esEmergencia={!!c.es_emergencia} onGenerar={()=>generarReporte("camino",c)} />
        ))}
        {(filtro==="todos"||filtro==="operativos") && operativos.map(op => (
          <ItemReporte key={op.id} emoji="🔧" folio={op.codigo} titulo={`Batea: ${op.numero_batea} — ${op.nombre_vecino||""}`} subtitulo={op.direccion_batea||""}
            info={`${op.fecha_inicio?`Inicio: ${op.fecha_inicio}`:""}${op.fecha_termino?` → ${op.fecha_termino}`:""} · 📷 ${(op.fotos_antes?.length||0)} antes / ${(op.fotos_despues?.length||0)} después`}
            color="#6A1B9A" onGenerar={()=>generarReporte("operativo",op)} />
        ))}
        {(filtro==="todos"||filtro==="op_central") && ocLista.map(op => (
          <ItemReporte key={op.id} emoji="🏛️" folio={op.codigo}
            titulo={op.titulo}
            subtitulo={`${op.departamento||""} ${op.departamento&&op.sector?"·":""} ${op.sector||""}`}
            info={`${op.responsable_principal?`👤 ${op.responsable_principal}`:""} ${op.fecha_inicio?`· Inicio: ${op.fecha_inicio}`:""}${op.fecha_termino?` → ${op.fecha_termino}`:""} · 📷 ${(op.fotos_antes?.length||0)} antes / ${(op.fotos_despues?.length||0)} después`}
            color="#1B5E20" esEmergencia={op.tipo_operativo==="emergencia"} onGenerar={()=>generarReporte("operativo_central",op)} />
        ))}
        {total === 0 && (
          <div style={{ textAlign:"center", padding:60, color:"#888" }}>
            <div style={{ fontSize:48, marginBottom:12 }}>📄</div>
            <div style={{ fontSize:16, fontWeight:600 }}>Sin registros para reportar</div>
            <div style={{ fontSize:13, marginTop:6 }}>Los reportes aparecerán cuando se asignen bateas, desmalezados o caminos.</div>
          </div>
        )}
      </div>
    </div>
  );
}
// ═══════════════════════════════════════════════════════════════════════════════
// REPORTES ASEO (AseoRuta · Laguna Verde)
// Los reportes de vecinos viven en AseoRuta; BateaControl los ve y gestiona a
// través de /api/aseo/* (backend). La respuesta que se escribe aquí la ve el
// vecino al consultar su folio.
// ═══════════════════════════════════════════════════════════════════════════════
const COLOR_ASEO = "#00796B";
const BG_ASEO = "#E0F2F1";
const ESTADOS_ASEO = [
  ["recibido", "Recibido"],
  ["en_gestion", "En gestión"],
  ["resuelto", "Resuelto"],
  ["derivado", "Derivado"],
  ["cerrado_sin_accion", "Cerrado sin acción"],
];
const TIPO_ASEO_ICON = { microbasural:"🗑️", no_paso_camion:"🚛", denuncia_anonima:"🚨", consulta:"💬" };

// Las fotos se piden con fetch (lleva el header de ngrok) y se muestran como blob
function FotoAseo({ ruta, alto=110 }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let vivo = true, objeto = null;
    fetch(`${API_URL}${ruta}`)
      .then(r => { if (!r.ok) throw new Error(); return r.blob(); })
      .then(b => { objeto = URL.createObjectURL(b); if (vivo) setUrl(objeto); })
      .catch(() => vivo && setError(true));
    return () => { vivo = false; if (objeto) URL.revokeObjectURL(objeto); };
  }, [ruta]);
  if (error) return <div style={{ height:alto, display:"flex", alignItems:"center", justifyContent:"center", background:"#F5F5F5", borderRadius:8, fontSize:11, color:"#999" }}>Foto no disponible</div>;
  if (!url) return <div style={{ height:alto, display:"flex", alignItems:"center", justifyContent:"center", background:"#F5F5F5", borderRadius:8, fontSize:11, color:"#999" }}>⏳</div>;
  return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="foto" style={{ width:"100%", height:alto, objectFit:"cover", borderRadius:8, border:"1px solid #DDD" }} /></a>;
}

function ModalCasoAseo({ caso, onClose, onGuardado }) {
  const [estado, setEstado] = useState(caso.estado_aseo);
  const [comentario, setComentario] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const tieneCoords = caso.latitud && caso.longitud;
  const guardar = async () => {
    if (["derivado","cerrado_sin_accion"].includes(estado) && !comentario.trim()) {
      setError("Para derivar o cerrar sin acción, escriba el motivo (lo verá el vecino)."); return;
    }
    setGuardando(true); setError("");
    try {
      const res = await fetch(`${API_URL}/api/aseo/casos/${caso.id}/estado`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ estado, comentario })
      });
      const data = await res.json();
      if (!res.ok) { setError(data.detail || "Error al guardar"); setGuardando(false); return; }
      alert(data.correo_enviado ? "✅ Guardado y avisado al vecino por correo" : "✅ Guardado. El vecino lo verá al consultar su folio.");
      onGuardado();
    } catch { setError("Error de conexión"); }
    setGuardando(false);
  };
  return (
    <Modal titulo={`${TIPO_ASEO_ICON[caso.tipo]||"♻️"} ${caso.folio} — ${caso.tipo_texto}`} color={caso.tipo==="denuncia_anonima"?C.rojo:COLOR_ASEO} onClose={onClose}>
      <div style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
        <span style={{ background:BG_ASEO, color:COLOR_ASEO, padding:"3px 10px", borderRadius:20, fontSize:12, fontWeight:700 }}>{caso.estado_texto}</span>
        {caso.anonimo && <span style={{ background:"#ECFDF5", color:"#065F46", padding:"3px 10px", borderRadius:20, fontSize:12, fontWeight:700 }}>🔒 Anónima</span>}
        {caso.revisar_al_cierre && <span style={{ background:"#FEF3C7", color:"#92400E", padding:"3px 10px", borderRadius:20, fontSize:12, fontWeight:700 }}>Revisar al cierre de jornada</span>}
        <span style={{ fontSize:12, color:"#888" }}>{caso.fecha_solicitud} · {caso.dias_pendiente} día(s)</span>
      </div>
      <SeccionForm titulo="📝 Lo que reporta el vecino" color={COLOR_ASEO}>
        <div style={{ fontSize:14, whiteSpace:"pre-wrap", lineHeight:1.5 }}>{caso.descripcion || "Sin descripción"}</div>
        {caso.fecha_hecho && <div style={{ fontSize:12, color:"#555", marginTop:8 }}><b>Cuándo ocurrió (aprox.):</b> {caso.fecha_hecho}</div>}
        {caso.en_vehiculo && (
          <div style={{ fontSize:13, marginTop:8, fontWeight:600 }}>🚗 Desde vehículo
            {caso.patente && <> · Patente <span style={{ fontFamily:"monospace", fontWeight:800, letterSpacing:2, border:"2px solid #111", borderRadius:6, padding:"0 6px" }}>{caso.patente}</span></>}
            {caso.vehiculo_desc && <> · {caso.vehiculo_desc}</>}
          </div>
        )}
        {caso.persona_desc && <div style={{ fontSize:12, color:"#555", marginTop:6 }}><b>Persona:</b> {caso.persona_desc}</div>}
      </SeccionForm>
      <SeccionForm titulo="📍 Ubicación y contacto" color={COLOR_ASEO}>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
          <DetalleFila label="Sector / Ruta" valor={caso.sector || "Fuera de las rutas"} />
          <DetalleFila label="Vecino" valor={caso.anonimo ? "Denunciante anónimo (no se guardan sus datos)" : caso.nombre_vecino} />
          {!caso.anonimo && <DetalleFila label="Teléfono" valor={caso.telefono} />}
          {!caso.anonimo && <DetalleFila label="Correo" valor={caso.correo} />}
          {tieneCoords && (
            <div style={{ gridColumn:"1/-1" }}>
              <a href={`https://www.google.com/maps?q=${caso.latitud},${caso.longitud}`} target="_blank" rel="noreferrer" style={{ fontSize:12, color:COLOR_ASEO, fontWeight:600 }}>📍 Ver ubicación en Google Maps →</a>
            </div>
          )}
        </div>
      </SeccionForm>
      {caso.fotos.length > 0 && (
        <SeccionForm titulo={`📷 Fotos (${caso.fotos.length})`} color={COLOR_ASEO}>
          <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:10 }}>
            {caso.fotos.map(r => <FotoAseo key={r} ruta={r} />)}
          </div>
        </SeccionForm>
      )}
      <SeccionForm titulo="✍️ Gestionar" color={COLOR_ASEO}>
        <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
          <Field label="Estado">
            <select style={inp} value={estado} onChange={e=>setEstado(e.target.value)}>
              {ESTADOS_ASEO.map(([v,t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </Field>
          <Field label="Respuesta para el vecino (la ve al consultar su folio)">
            <textarea style={{...inp, minHeight:70, resize:"vertical"}} value={comentario} onChange={e=>setComentario(e.target.value)} placeholder="Ej: Se coordinó el retiro para esta semana." />
          </Field>
          {error && <div style={{ fontSize:12, color:C.rojo }}>{error}</div>}
        </div>
      </SeccionForm>
      <BotonesModal onClose={onClose} onGuardar={guardar} guardando={guardando} subiendo={false} />
    </Modal>
  );
}

// ── INGRESAR SOLICITUD DE ASEO EN OFICINA (vecino que la trae en papel) ───────
function SelectorPuntoAseo({ punto, setPunto }) {
  useMapEvents({ click(e) { setPunto([ +e.latlng.lat.toFixed(6), +e.latlng.lng.toFixed(6) ]); } });
  return punto ? <Marker position={punto} /> : null;
}

function ModalNuevaSolicitudAseo({ usuario, onClose, onGuardado }) {
  const [tipo, setTipo] = useState("microbasural");
  const [descripcion, setDescripcion] = useState("");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [correo, setCorreo] = useState("");
  const [punto, setPunto] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const necesitaPunto = tipo !== "consulta";
  const guardar = async () => {
    setError("");
    if (necesitaPunto && !punto) { setError("Marca la ubicación en el mapa (haz clic donde corresponde)."); return; }
    if (!descripcion.trim()) { setError("Escribe una breve descripción de la solicitud."); return; }
    setGuardando(true);
    try {
      const res = await fetch(`${API_URL}/api/aseo/casos`, {
        method:"POST", headers:{ "Content-Type":"application/json" },
        body: JSON.stringify({ tipo, descripcion, lat: punto?punto[0]:null, lon: punto?punto[1]:null, nombre, telefono, correo, ingresado_por: usuario?.nombre || "oficina" })
      });
      const data = await res.json();
      if (!res.ok) { setError(data.detail || "No se pudo registrar la solicitud"); setGuardando(false); return; }
      alert(`✅ Solicitud registrada.\n\nFolio: ${data.folio}\n\nEntrégale este folio al vecino para que consulte el estado.`);
      onGuardado();
    } catch { setError("Error de conexión con el servidor"); setGuardando(false); }
  };
  return (
    <Modal titulo="➕ Ingresar solicitud de aseo (oficina)" color={COLOR_ASEO} onClose={onClose}>
      <div style={{ background:BG_ASEO, border:`1px solid ${COLOR_ASEO}33`, borderRadius:8, padding:"10px 14px", fontSize:13, color:"#00695C" }}>
        Para cuando el vecino trae la solicitud en papel o la hace por teléfono. Queda guardada en AseoRuta con su folio, igual que las que ingresan los vecinos por internet.
      </div>
      <SeccionForm titulo="Tipo de solicitud" color={COLOR_ASEO}>
        <select style={inp} value={tipo} onChange={e=>setTipo(e.target.value)}>
          <option value="microbasural">🗑️ Microbasural / punto sucio</option>
          <option value="no_paso_camion">🚛 No pasó el camión</option>
          <option value="consulta">💬 Consulta</option>
        </select>
      </SeccionForm>
      <SeccionForm titulo="Detalle de la solicitud" color={COLOR_ASEO}>
        <Field label="Descripción (qué informa o pide el vecino)">
          <textarea style={{ ...inp, minHeight:70, resize:"vertical" }} value={descripcion} onChange={e=>setDescripcion(e.target.value)} placeholder="Ej: Acumulación de basura en la esquina de calle ..." />
        </Field>
      </SeccionForm>
      {necesitaPunto && (
        <SeccionForm titulo="📍 Ubicación — haz clic en el mapa" color={COLOR_ASEO}>
          <div style={{ height:260, borderRadius:10, overflow:"hidden", border:"1px solid #CFD8DC" }}>
            <MapContainer center={[-33.12,-71.675]} zoom={14} style={{ height:"100%", width:"100%" }}>
              <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap" />
              <SelectorPuntoAseo punto={punto} setPunto={setPunto} />
            </MapContainer>
          </div>
          <div style={{ marginTop:8, fontSize:12, fontFamily:"monospace", color: punto?COLOR_ASEO:"#999" }}>
            {punto ? `✅ ${punto[0]}, ${punto[1]}` : "Sin ubicación marcada — haz clic en el mapa"}
          </div>
        </SeccionForm>
      )}
      <SeccionForm titulo="Datos del vecino (opcional)" color={COLOR_ASEO}>
        <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
          <Field label="Nombre"><input style={inp} value={nombre} onChange={e=>setNombre(e.target.value)} placeholder="Nombre del vecino" /></Field>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
            <Field label="Teléfono"><input style={inp} value={telefono} onChange={e=>setTelefono(e.target.value)} placeholder="+56 9 ..." /></Field>
            <Field label="Correo"><input style={inp} value={correo} onChange={e=>setCorreo(e.target.value)} placeholder="correo@ejemplo.cl" /></Field>
          </div>
          <div style={{ fontSize:12, color:"#888" }}>Si dejas el correo, el vecino recibe la confirmación con su folio por correo.</div>
        </div>
      </SeccionForm>
      {error && <div style={{ fontSize:12, color:C.rojo }}>{error}</div>}
      <BotonesModal onClose={onClose} onGuardar={guardar} guardando={guardando} subiendo={false} />
    </Modal>
  );
}

function ViewAseo({ usuario }) {
  const [casos, setCasos] = useState([]);
  const [resumen, setResumen] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("pendientes");
  const [tipo, setTipo] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const [abierto, setAbierto] = useState(null);
  const [nuevaSolicitud, setNuevaSolicitud] = useState(false);
  const cargar = useCallback(async () => {
    try {
      const [rC, rR] = await Promise.all([fetch(`${API_URL}/api/aseo/casos`), fetch(`${API_URL}/api/aseo/resumen`)]);
      const dC = await rC.json();
      if (!rC.ok) { setError(dC.detail || "No se pudo leer AseoRuta"); setLoading(false); return; }
      setCasos(dC.casos || []); setError("");
      if (rR.ok) setResumen(await rR.json());
    } catch { setError("Error de conexión con el servidor"); }
    setLoading(false);
  }, []);
  useEffect(() => {
    cargar();
    const t = setInterval(cargar, 60000);   // los reportes llegan solos cada pocos minutos
    return () => clearInterval(t);
  }, [cargar]);
  const lista = casos.filter(c =>
    grupoEstado(c.estado) === tab &&
    (tipo === "todos" || c.tipo === tipo) &&
    (busqueda === "" || [c.folio, c.nombre_vecino, c.sector, c.descripcion, c.patente].some(v => (v||"").toLowerCase().includes(busqueda.toLowerCase())))
  );
  const fechaArchivo = new Date().toLocaleDateString("es-CL").replace(/\//g,"-");
  const columnasExport = ["Folio","Tipo","Fecha","Sector","Vecino","Contacto","Descripción","Patente","Estado"];
  const filasExport = () => lista.map(c => [c.folio, c.tipo_texto, c.fecha_solicitud, c.sector||"Fuera de rutas", c.nombre_vecino, c.anonimo?"—":[c.telefono,c.correo].filter(Boolean).join(" / "), c.descripcion, c.patente, c.estado_texto]);
  return (
    <div style={{ padding:28 }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}>
        <h1 style={{ margin:0, fontSize:22, fontWeight:700, color:"#1A2A3A" }}>♻️ Reportes Aseo — Laguna Verde</h1>
        <div style={{ display:"flex", gap:10 }}>
          <button onClick={()=>exportarListaExcel(filasExport(), columnasExport, `Reportes_Aseo_${fechaArchivo}.csv`)} style={{ background:"#E8F5E9", color:C.verde, border:`1px solid ${C.verde}33`, borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>📊 Excel</button>
          <button onClick={()=>exportarListaPDF(filasExport(), columnasExport, "Reportes Aseo — Laguna Verde", `Reportes_Aseo_${fechaArchivo}.pdf`)} style={{ background:"#FFEBEE", color:C.rojo, border:`1px solid ${C.rojo}33`, borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>📄 PDF</button>
          <button onClick={()=>setNuevaSolicitud(true)} style={{ background:COLOR_ASEO, color:"#FFF", border:"none", borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:700, cursor:"pointer" }}>➕ Ingresar solicitud</button>
          <button onClick={()=>{ setLoading(true); cargar(); }} style={{ background:BG_ASEO, color:COLOR_ASEO, border:`1px solid ${COLOR_ASEO}33`, borderRadius:8, padding:"10px 16px", fontSize:13, fontWeight:600, cursor:"pointer" }}>↻ Actualizar</button>
        </div>
      </div>
      <p style={{ margin:"0 0 18px", color:"#666", fontSize:14 }}>Reportes que envían los vecinos desde la página de aseo (microbasurales, "no pasó el camión", denuncias anónimas y consultas). Haz clic en una fila para ver el detalle y responder.</p>
      {error && <div style={{ background:"#FFEBEE", border:"1px solid #FFCDD2", borderRadius:8, padding:"10px 14px", fontSize:13, color:C.rojo, marginBottom:16 }}>⚠️ {error}</div>}
      {resumen && (
        <div style={{ display:"grid", gridTemplateColumns:"repeat(5,1fr)", gap:12, marginBottom:20 }}>
          <KPICard label="Pendientes" value={resumen.pendientes} icon="⏳" color={C.rojo} bg={C.rojoS} />
          <KPICard label="En gestión" value={resumen.en_curso} icon="🚧" color={C.naranja} bg={C.naranjaS} />
          <KPICard label="Cerrados" value={resumen.completados} icon="✅" color={C.verde} bg={C.verdeS} />
          <KPICard label="Denuncias anónimas" value={resumen.denuncias} icon="🚨" color={C.morado} bg={C.moradoS} />
          <KPICard label="Este mes" value={resumen.este_mes} icon="📅" color={COLOR_ASEO} bg={BG_ASEO} />
        </div>
      )}
      <TabsEtapa valor={tab} onChange={setTab} lista={casos} color={COLOR_ASEO} />
      <div style={{ display:"flex", gap:12, marginBottom:20 }}>
        <input placeholder="🔍 Buscar folio, vecino, sector, patente..." value={busqueda} onChange={e=>setBusqueda(e.target.value)} style={{ flex:1, padding:"10px 14px", borderRadius:8, border:"1px solid #DDD", fontSize:14, outline:"none" }} />
        <select value={tipo} onChange={e=>setTipo(e.target.value)} style={{ padding:"10px 14px", borderRadius:8, border:"1px solid #DDD", fontSize:14, background:"#FFF", cursor:"pointer" }}>
          <option value="todos">Todos los tipos</option>
          <option value="microbasural">🗑️ Microbasural</option>
          <option value="no_paso_camion">🚛 No pasó el camión</option>
          <option value="denuncia_anonima">🚨 Denuncia anónima</option>
          <option value="consulta">💬 Consulta</option>
        </select>
      </div>
      {loading ? <div style={{ textAlign:"center", padding:40, color:"#888" }}>⏳ Cargando...</div> : (
        <TablaGenerica
          columnas={["Folio","Tipo","Fecha","Sector","Vecino","Descripción","Fotos","Estado","Días"]}
          filas={lista.map((c,i) => ({
            key:c.id, critica:c.tipo==="denuncia_anonima"&&c.estado==="pendiente", par:i%2===0,
            onClick:()=>setAbierto(c),
            celdas:[
              <span style={{ fontFamily:"monospace", color:COLOR_ASEO, fontWeight:600, fontSize:12 }}>{c.folio}</span>,
              <span style={{ fontSize:12 }}>{TIPO_ASEO_ICON[c.tipo]} {c.tipo_texto}{c.patente && <span style={{ marginLeft:6, fontFamily:"monospace", fontWeight:700 }}>[{c.patente}]</span>}</span>,
              <span style={{ fontSize:12, color:"#666" }}>{c.fecha_solicitud}</span>,
              <span style={{ fontSize:12, color:"#666" }}>{c.sector || "Fuera de rutas"}</span>,
              <span style={{ fontSize:12 }}>{c.nombre_vecino}</span>,
              <span style={{ fontSize:12, color:"#555", maxWidth:260, display:"inline-block", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{c.descripcion}</span>,
              <span style={{ fontSize:12 }}>{c.fotos.length ? `📷 ${c.fotos.length}` : "—"}</span>,
              <span style={{ background:BG_ASEO, color:COLOR_ASEO, padding:"2px 8px", borderRadius:20, fontSize:11, fontWeight:600, whiteSpace:"nowrap" }}>{c.estado_texto}</span>,
              <span style={{ fontWeight:700, color:c.dias_pendiente>=7?C.rojo:c.dias_pendiente>=3?C.naranja:C.verde }}>{c.dias_pendiente}d</span>,
            ]
          }))}
          total={casos.length}
        />
      )}
      {abierto && <ModalCasoAseo caso={abierto} onClose={()=>setAbierto(null)} onGuardado={()=>{ setAbierto(null); cargar(); }} />}
      {nuevaSolicitud && <ModalNuevaSolicitudAseo usuario={usuario} onClose={()=>setNuevaSolicitud(false)} onGuardado={()=>{ setNuevaSolicitud(false); setLoading(true); cargar(); }} />}
    </div>
  );
}
// ── BOTONES DE ACCIÓN AGRUPADOS (Asignar / Editar / Realizada / Eliminar) ─────
function BotonesAccion({ id, endpoint, estado, color, onAsignar, onEditar, onRecargar, labelAsignar="📋 Asignar" }) {
  const [cerrando, setCerrando] = useState(false);
  const handleCerrar = async (fotos_despues, observaciones) => {
    try {
      const res = await fetch(`${API_URL}/api/${endpoint}/${id}/cerrar`, {
        method:"PUT", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ fotos_despues, observaciones_cierre:observaciones })
      });
      const data = await res.json();
      if (res.ok) { alert("✅ "+(data.mensaje||"Marcado como realizada")); setCerrando(false); onRecargar(); }
      else alert("❌ "+(data.detail||"Error"));
    } catch { alert("❌ Error de conexión"); }
  };
  const handleEliminar = async () => {
    if (!window.confirm("¿Eliminar este registro? Esta acción no se puede deshacer.")) return;
    try {
      const res = await fetch(`${API_URL}/api/${endpoint}/${id}`, { method:"DELETE" });
      const data = await res.json();
      if (res.ok) { alert("✅ "+data.mensaje); onRecargar(); }
      else alert("❌ "+(data.detail||"Error"));
    } catch { alert("❌ Error de conexión"); }
  };
  // Estados finales — ya no se puede asignar ni marcar realizada
  const estadoFinal = ["completado","instalada","retirada","finalizada"].includes(estado);
  const btnBase = {
    padding:"6px 0", borderRadius:7, fontSize:12, fontWeight:700,
    cursor:"pointer", width:96, textAlign:"center",
    border:"1px solid transparent", display:"flex",
    alignItems:"center", justifyContent:"center", gap:4
  };
  return (
    <div style={{ display:"flex", flexDirection:"column", gap:4, alignItems:"stretch", minWidth:100 }}>
      {/* Asignar — siempre visible */}
      {onAsignar && (
        <button onClick={onAsignar} style={{...btnBase, background:color, color:"#FFF", border:`1px solid ${color}`}}>
          {labelAsignar}
        </button>
      )}
      {/* Editar — siempre visible */}
      <button onClick={onEditar} style={{...btnBase, background:"#FFF", color:"#E65100", border:"1px solid #E65100"}}>
        ✏️ Editar
      </button>
      {/* Realizada — siempre visible */}
      <button onClick={()=>setCerrando(true)} style={{...btnBase, background:"#FFF", color:C.verde, border:`1px solid ${C.verde}`}}>
        ✅ Realizada
      </button>
      {/* Eliminar — siempre visible */}
      <button onClick={handleEliminar} style={{...btnBase, background:"#FFF", color:C.rojo, border:`1px solid ${C.rojo}`}}>
        🗑️ Eliminar
      </button>
      {cerrando && <ModalCierre titulo="✅ Marcar como realizada" color={color} onClose={()=>setCerrando(false)} onConfirmar={handleCerrar} />}
    </div>
  );
}
// ── BUSCADOR GLOBAL (bateas, desmalezados, caminos y visitas) ────────────────
function normTxt(s) { return String(s||"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,""); }
function normRut(s) { return String(s||"").toLowerCase().replace(/[.\-\s]/g,""); }

function BuscadorGlobal({ solicitudes, desmalezados, caminos, visitas, operativosCentrales, onSeleccionar }) {
  const [q, setQ] = useState("");
  const [abierto, setAbierto] = useState(false);
  const texto = normTxt(q).trim();
  const tokens = texto.split(/\s+/).filter(Boolean);
  const rutQ = normRut(q);
  const orden = { pendientes:0, en_curso:1, realizadas:2 };
  let resultados = [];
  if (texto.length >= 2) {
    const fuentes = [
      { tipo:"batea",       emoji:"🗑️", label:"Batea",        color:C.azul,    lista:solicitudes,  nombre:r=>r.nombre_vecino,       extra:r=>r.observaciones },
      { tipo:"desmalezado", emoji:"🌿", label:"Desmalezado",  color:C.verde,   lista:desmalezados, nombre:r=>r.nombre_solicitante, extra:r=>r.descripcion },
      { tipo:"camino",      emoji:"🛤️", label:"Camino",       color:C.naranja, lista:caminos,      nombre:r=>r.nombre_solicitante, extra:r=>r.descripcion_problema },
      { tipo:"visita",      emoji:"🧭", label:"Visita",       color:C.morado,  lista:visitas,      nombre:r=>r.nombre_vecino,       extra:r=>r.motivo },
      { tipo:"op_central",  emoji:"🏛️", label:"Op. Central",  color:"#1B5E20", lista:(operativosCentrales||[]).map(o=>({...o, folio:o.codigo, direccion:o.sector||o.departamento||""})),
        nombre:r=>r.titulo, extra:r=>[r.descripcion, r.departamento, r.responsable_principal, (r.equipo||[]).join(" ")].join(" ") },
    ];
    for (const f of fuentes) {
      for (const r of (f.lista||[])) {
        const campos = normTxt([r.folio, f.nombre(r), r.direccion, r.telefono, r.rut, r.numero_batea, r.responsable, f.extra(r)].join(" "));
        const okTexto = tokens.every(t => campos.includes(t));
        const okRut = rutQ.length >= 4 && normRut(r.rut).includes(rutQ);
        if (okTexto || okRut) {
          resultados.push({ tipo:f.tipo, emoji:f.emoji, label:f.label, color:f.color, nombre:f.nombre(r), registro:r });
        }
      }
    }
    resultados.sort((a,b) => (orden[grupoEstado(a.registro.estado)]||0) - (orden[grupoEstado(b.registro.estado)]||0));
  }
  const total = resultados.length;
  const mostrados = resultados.slice(0, 40);
  const elegir = (res) => { setAbierto(false); onSeleccionar(res); };
  return (
    <div style={{ position:"relative", maxWidth:720 }}>
      <div style={{ display:"flex", alignItems:"center", gap:8, background:"#FFF", border:"2px solid #1565C0", borderRadius:12, padding:"0 12px" }}>
        <span style={{ fontSize:18 }}>🔍</span>
        <input
          value={q}
          onChange={e=>{ setQ(e.target.value); setAbierto(true); }}
          onFocus={()=>setAbierto(true)}
          onKeyDown={e=>{ if (e.key==="Escape") { setAbierto(false); e.target.blur(); } if (e.key==="Enter" && mostrados.length>0) elegir(mostrados[0]); }}
          placeholder="Buscar en todo el sistema: nombre, RUT, dirección, teléfono, folio u operativo..."
          style={{ flex:1, border:"none", outline:"none", padding:"11px 4px", fontSize:14, background:"transparent" }}
        />
        {q && <button onClick={()=>{ setQ(""); setAbierto(false); }} style={{ border:"none", background:"#EEE", borderRadius:"50%", width:22, height:22, cursor:"pointer", fontSize:13, lineHeight:1 }}>×</button>}
      </div>
      {abierto && texto.length >= 2 && (
        <>
          <div onClick={()=>setAbierto(false)} style={{ position:"fixed", inset:0, zIndex:1400 }} />
          <div style={{ position:"absolute", top:"calc(100% + 6px)", left:0, right:0, zIndex:1500, background:"#FFF", border:"1px solid #CCC", borderRadius:12, boxShadow:"0 12px 32px rgba(0,0,0,0.25)", maxHeight:460, overflowY:"auto" }}>
            {total === 0 ? (
              <div style={{ padding:20, textAlign:"center", color:"#888", fontSize:13 }}>Sin resultados para "{q}"</div>
            ) : (
              <>
                <div style={{ padding:"8px 14px", fontSize:11, color:"#888", borderBottom:"1px solid #EEE", position:"sticky", top:0, background:"#F8FAFE" }}>
                  {total} resultado(s){total>40 ? " — mostrando los primeros 40, afina la búsqueda" : ""} · Enter abre el primero
                </div>
                {mostrados.map(res => {
                  const r = res.registro;
                  const g = grupoEstado(r.estado);
                  return (
                    <div key={res.tipo+r.id} onClick={()=>elegir(res)} style={{ padding:"10px 14px", borderBottom:"1px solid #F0F0F0", cursor:"pointer", display:"flex", gap:12, alignItems:"center" }}
                      onMouseEnter={e=>e.currentTarget.style.background="#F0F7FF"} onMouseLeave={e=>e.currentTarget.style.background="#FFF"}>
                      <span style={{ fontSize:22 }}>{res.emoji}</span>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
                          <span style={{ fontFamily:"monospace", fontWeight:700, fontSize:12, color:res.color }}>{r.folio}</span>
                          <span style={{ fontWeight:600, fontSize:13 }}>{res.nombre || "Sin nombre"}</span>
                          {r.es_emergencia && <EmergenciaBadge small />}
                        </div>
                        <div style={{ fontSize:12, color:"#666", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>
                          {r.direccion}{r.rut && r.rut!=="SIN-RUT" ? ` · ${r.rut}` : ""}{r.telefono ? ` · ${r.telefono}` : ""}
                        </div>
                      </div>
                      <div style={{ textAlign:"right", whiteSpace:"nowrap" }}>
                        <div style={{ fontSize:10, color:"#888" }}>{res.label}</div>
                        <Badge estado={r.estado} small />
                        <div style={{ fontSize:10, color:"#999", marginTop:2 }}>{g==="pendientes"?"Pendientes":g==="en_curso"?"En curso":"Realizadas"}</div>
                      </div>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// USUARIOS Y CONTRASEÑAS
// ═══════════════════════════════════════════════════════════════════════════════
function LoginBC({ onIngresar }) {
  const [usuario, setUsuario] = useState("");
  const [clave, setClave] = useState("");
  const [error, setError] = useState("");
  const [entrando, setEntrando] = useState(false);
  const entrar = async (e) => {
    e.preventDefault();
    setEntrando(true); setError("");
    try {
      const res = await fetch(`${API_URL}/api/auth/ingresar`, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ usuario, clave })
      });
      const data = await res.json();
      if (!res.ok) { setError(data.detail || "No se pudo ingresar"); setEntrando(false); return; }
      guardarSesion(data);
      onIngresar(data.usuario);
    } catch { setError("No hay conexión con el servidor de BateaControl."); }
    setEntrando(false);
  };
  return (
    <div style={{ minHeight:"100vh", display:"flex", alignItems:"center", justifyContent:"center", background:"#0D2137", fontFamily:"-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif", padding:20 }}>
      <form onSubmit={entrar} style={{ background:"#FFF", borderRadius:16, padding:32, width:"100%", maxWidth:380, display:"flex", flexDirection:"column", gap:14, boxShadow:"0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:6 }}>
          <div style={{ width:44, height:44, background:C.azulC, borderRadius:12, display:"flex", alignItems:"center", justifyContent:"center", fontSize:24 }}>🗑️</div>
          <div>
            <div style={{ fontWeight:800, fontSize:18, color:"#1A2A3A" }}>BateaControl</div>
            <div style={{ fontSize:12, color:"#888" }}>Sistema Municipal — acceso interno</div>
          </div>
        </div>
        <Field label="Usuario">
          <input style={inp} value={usuario} onChange={e=>setUsuario(e.target.value)} autoFocus required autoComplete="username" />
        </Field>
        <Field label="Contraseña">
          <input style={inp} type="password" value={clave} onChange={e=>setClave(e.target.value)} required autoComplete="current-password" />
        </Field>
        {error && <div style={{ fontSize:13, color:C.rojo, fontWeight:600 }}>{error}</div>}
        <button type="submit" disabled={entrando} style={{ padding:"12px", borderRadius:10, border:"none", background:entrando?"#888":C.azul, color:"#FFF", fontSize:15, fontWeight:700, cursor:entrando?"not-allowed":"pointer" }}>
          {entrando ? "⏳ Entrando..." : "Entrar"}
        </button>
        <div style={{ fontSize:11, color:"#999", textAlign:"center" }}>¿Olvidó su contraseña? Pídale al administrador que la cambie.</div>
      </form>
    </div>
  );
}

function ModalClaveBC({ onClose }) {
  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [msg, setMsg] = useState("");
  const guardar = async () => {
    const res = await fetch(`${API_URL}/api/auth/cambiar-clave`, {
      method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({ actual, nueva })
    });
    const data = await res.json();
    setMsg(res.ok ? "✅ Contraseña cambiada." : "❌ " + (data.detail || "Error"));
    if (res.ok) { setActual(""); setNueva(""); }
  };
  return (
    <Modal titulo="🔑 Cambiar mi contraseña" color={C.azul} onClose={onClose}>
      <Field label="Contraseña actual"><input style={inp} type="password" value={actual} onChange={e=>setActual(e.target.value)} /></Field>
      <Field label="Nueva contraseña (mínimo 8)"><input style={inp} type="password" value={nueva} onChange={e=>setNueva(e.target.value)} /></Field>
      {msg && <div style={{ fontSize:13, fontWeight:600 }}>{msg}</div>}
      <BotonesModal onClose={onClose} onGuardar={guardar} guardando={false} subiendo={false} />
    </Modal>
  );
}

function ViewUsuariosBC({ yo }) {
  const [lista, setLista] = useState([]);
  const [nuevo, setNuevo] = useState({ nombre:"", usuario:"", clave:"", rol:"operador" });
  const [msg, setMsg] = useState("");
  const cargar = useCallback(async () => {
    const res = await fetch(`${API_URL}/api/usuarios`);
    if (res.ok) setLista((await res.json()).usuarios || []);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const llamar = async (ruta, metodo, body, ok) => {
    setMsg("");
    const res = await fetch(`${API_URL}${ruta}`, { method:metodo, headers:{"Content-Type":"application/json"}, body:JSON.stringify(body) });
    const data = await res.json();
    if (res.ok) { setMsg("✅ " + ok); cargar(); return true; }
    setMsg("❌ " + (data.detail || "Error")); return false;
  };
  const crear = async () => {
    if (await llamar("/api/usuarios", "POST", nuevo, `Usuario ${nuevo.usuario} creado. Entréguele su usuario y la contraseña inicial.`))
      setNuevo({ nombre:"", usuario:"", clave:"", rol:"operador" });
  };
  const fmt = (f) => f ? new Date(f).toLocaleString("es-CL", { dateStyle:"short", timeStyle:"short" }) : "Nunca";
  const set = (k,v) => setNuevo(n=>({...n,[k]:v}));
  return (
    <div style={{ padding:28 }}>
      <h1 style={{ margin:"0 0 6px", fontSize:22, fontWeight:700, color:"#1A2A3A" }}>👥 Usuarios de BateaControl</h1>
      <p style={{ margin:"0 0 18px", color:"#666", fontSize:14 }}>Operador: usa todo BateaControl. Administrador: además crea y desactiva usuarios.</p>
      <SeccionForm titulo="➕ Crear usuario" color={C.azul}>
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr 140px auto", gap:10, alignItems:"end" }}>
          <Field label="Nombre"><input style={inp} value={nuevo.nombre} onChange={e=>set("nombre",e.target.value)} placeholder="Nombre y apellido" /></Field>
          <Field label="Usuario"><input style={inp} value={nuevo.usuario} onChange={e=>set("usuario",e.target.value)} placeholder="ej. maria.perez" /></Field>
          <Field label="Contraseña inicial"><input style={inp} value={nuevo.clave} onChange={e=>set("clave",e.target.value)} placeholder="mínimo 8" /></Field>
          <Field label="Rol">
            <select style={inp} value={nuevo.rol} onChange={e=>set("rol",e.target.value)}>
              <option value="operador">Operador</option>
              <option value="admin">Administrador</option>
            </select>
          </Field>
          <button onClick={crear} style={{ padding:"10px 18px", borderRadius:8, border:"none", background:C.azul, color:"#FFF", fontWeight:700, cursor:"pointer", height:42 }}>Crear</button>
        </div>
      </SeccionForm>
      {msg && <div style={{ margin:"12px 0", fontSize:13, fontWeight:600 }}>{msg}</div>}
      <div style={{ marginTop:16 }}>
        <TablaGenerica
          columnas={["Nombre","Usuario","Rol","Último acceso","Estado","Acción"]}
          filas={lista.map((u,i) => {
            const esYo = u.id === yo.id;
            return {
              key:u.id, par:i%2===0,
              celdas:[
                <span style={{ fontWeight:600, opacity:u.activo?1:.5 }}>{u.nombre}{esYo && " (usted)"}</span>,
                <span style={{ fontFamily:"monospace", fontSize:12 }}>{u.usuario}</span>,
                <select value={u.rol} disabled={esYo} onChange={e=>llamar(`/api/usuarios/${u.id}`, "PATCH", { rol:e.target.value }, "Rol actualizado")} style={{ padding:"5px 8px", borderRadius:6, border:"1px solid #DDD" }}>
                  <option value="operador">Operador</option>
                  <option value="admin">Administrador</option>
                </select>,
                <span style={{ fontSize:12, color:"#666" }}>{fmt(u.ultimo_acceso)}</span>,
                <span style={{ fontSize:12, fontWeight:600, color:u.activo?C.verde:"#999" }}>{u.activo?"Activo":"Desactivado"}</span>,
                <div style={{ display:"flex", gap:6 }}>
                  {!esYo && <button onClick={()=>{ const c = window.prompt(`Nueva contraseña para ${u.nombre} (mínimo 8):`); if (c) llamar(`/api/usuarios/${u.id}`, "PATCH", { clave:c }, "Contraseña cambiada"); }} style={{ padding:"5px 10px", borderRadius:6, border:"1px solid #DDD", background:"#FFF", cursor:"pointer", fontSize:12 }}>🔑 Clave</button>}
                  {!esYo && <button onClick={()=>llamar(`/api/usuarios/${u.id}`, "PATCH", { activo:!u.activo }, u.activo?"Usuario desactivado":"Usuario activado")} style={{ padding:"5px 10px", borderRadius:6, border:`1px solid ${u.activo?C.rojo:C.verde}`, background:"#FFF", color:u.activo?C.rojo:C.verde, cursor:"pointer", fontSize:12 }}>{u.activo?"Desactivar":"Activar"}</button>}
                </div>
              ]
            };
          })}
          total={lista.length}
        />
      </div>
    </div>
  );
}
// ── APP PRINCIPAL ─────────────────────────────────────────────────────────────
function ViewSecretario() {
  const [mensajes, setMensajes] = useState(() => { try { return JSON.parse(sessionStorage.getItem("bc_chat") || "[]"); } catch { return []; } });
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [estado, setEstado] = useState(null);
  useEffect(() => {
    fetch(`${API_URL}/api/secretario/estado`).then(r=>r.json()).then(setEstado).catch(()=>setEstado({ ok:false }));
  }, []);
  useEffect(() => { try { sessionStorage.setItem("bc_chat", JSON.stringify(mensajes)); } catch { /* lleno */ } }, [mensajes]);
  const enviar = async () => {
    const t = texto.trim();
    if (!t || enviando) return;
    const nuevos = [...mensajes, { rol:"user", contenido:t }];
    setMensajes(nuevos); setTexto(""); setEnviando(true);
    try {
      const res = await fetch(`${API_URL}/api/secretario/chat`, {
        method:"POST", headers:{ "Content-Type":"application/json" },
        body: JSON.stringify({ mensajes: nuevos })
      });
      const data = await res.json();
      setMensajes([...nuevos, { rol:"assistant", contenido: res.ok ? (data.respuesta || "(sin respuesta)") : ("⚠️ " + (data.detail || "Error")) }]);
    } catch { setMensajes([...nuevos, { rol:"assistant", contenido:"⚠️ Error de conexión con el servidor." }]); }
    setEnviando(false);
  };
  const sugerencias = ["Resúmeme el día", "¿Qué casos de aseo llevan más días sin respuesta?", "¿Cuántas bateas hay pendientes?"];
  return (
    <div style={{ padding:28, maxWidth:840, margin:"0 auto", display:"flex", flexDirection:"column", height:"calc(100vh - 62px)" }}>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between" }}>
        <h1 style={{ margin:"0 0 4px", fontSize:22, fontWeight:700, color:"#1A2A3A" }}>🤖 Asistente</h1>
        {mensajes.length>0 && <button onClick={()=>{ setMensajes([]); try{ sessionStorage.removeItem("bc_chat"); }catch{} }} style={{ border:"1px solid #DDD", background:"#FFF", color:"#666", borderRadius:8, padding:"6px 12px", fontSize:12, cursor:"pointer" }}>🗑️ Limpiar</button>}
      </div>
      <p style={{ margin:"0 0 12px", color:"#666", fontSize:14 }}>Tu secretario interno. Lee los datos del panel (solo lectura) y te ayuda a resumir, buscar y redactar. 100% local.</p>
      {estado && !estado.ok && (
        <div style={{ background:"#FFF3E0", border:"1px solid #FFE0B2", borderRadius:8, padding:"10px 14px", fontSize:13, color:C.naranja, marginBottom:12 }}>
          ⚠️ El asistente local (Ollama) no responde. Enciéndelo en el equipo y baja el modelo para poder usarlo.
        </div>
      )}
      {estado && estado.ok && !estado.instalado && (
        <div style={{ background:"#FFF3E0", border:"1px solid #FFE0B2", borderRadius:8, padding:"10px 14px", fontSize:13, color:C.naranja, marginBottom:12 }}>
          ⚠️ Ollama está encendido pero falta el modelo <b>{estado.modelo}</b>. Instálalo con: <code style={{ background:"#FFF", padding:"1px 6px", borderRadius:4 }}>ollama pull {estado.modelo}</code>
        </div>
      )}
      <div style={{ flex:1, overflowY:"auto", background:"#F8FAFE", borderRadius:12, padding:16, display:"flex", flexDirection:"column", gap:10 }}>
        {mensajes.length===0 && (
          <div style={{ color:"#888", fontSize:14 }}>
            Pregúntame algo. Por ejemplo:
            <div style={{ display:"flex", flexWrap:"wrap", gap:8, marginTop:10 }}>
              {sugerencias.map(sg => (
                <button key={sg} onClick={()=>setTexto(sg)} style={{ border:"1px solid #BBDEFB", background:"#FFF", color:C.azul, borderRadius:20, padding:"6px 12px", fontSize:12, cursor:"pointer" }}>{sg}</button>
              ))}
            </div>
          </div>
        )}
        {mensajes.map((m,i) => (
          <div key={i} style={{ alignSelf: m.rol==="user"?"flex-end":"flex-start", maxWidth:"85%", background: m.rol==="user"?C.azul:"#FFF", color: m.rol==="user"?"#FFF":"#1A2A3A", border: m.rol==="user"?"none":"1px solid #E0E0E0", borderRadius:12, padding:"10px 14px", fontSize:14, whiteSpace:"pre-wrap", lineHeight:1.5 }}>
            {m.contenido}
          </div>
        ))}
        {enviando && <div style={{ alignSelf:"flex-start", color:"#888", fontSize:13 }}>⏳ Pensando…</div>}
      </div>
      <div style={{ display:"flex", gap:10, marginTop:12 }}>
        <textarea value={texto} onChange={e=>setTexto(e.target.value)} onKeyDown={e=>{ if (e.key==="Enter" && !e.shiftKey) { e.preventDefault(); enviar(); } }} placeholder="Escribe tu pregunta… (Enter envía, Shift+Enter nueva línea)" style={{ flex:1, padding:"10px 14px", borderRadius:10, border:"1px solid #DDD", fontSize:14, outline:"none", resize:"none", minHeight:46, fontFamily:"inherit" }} />
        <button onClick={enviar} disabled={enviando} style={{ padding:"0 24px", borderRadius:10, border:"none", background:enviando?"#888":C.azul, color:"#FFF", fontSize:14, fontWeight:700, cursor:enviando?"not-allowed":"pointer" }}>Enviar</button>
      </div>
    </div>
  );
}

export default function App() {
  const [usuario, setUsuario] = useState(() => leerSesion()?.usuario || null);
  const [modalClave, setModalClave] = useState(false);
  useEffect(() => {
    const vencida = () => setUsuario(null);
    window.addEventListener("bc:sesion-vencida", vencida);
    return () => window.removeEventListener("bc:sesion-vencida", vencida);
  }, []);
  const salir = async () => {
    try { await fetch(`${API_URL}/api/auth/salir`, { method:"POST" }); } catch {}
    borrarSesion(); setUsuario(null);
  };
  const [activeView, setActiveView] = useState("dashboard");
  const [solicitudes, setSolicitudes] = useState([]);
  const [visitas, setVisitas] = useState([]);
  const [desmalezados, setDesmalezados] = useState([]);
  const [caminos, setCaminos] = useState([]);
  const [operativos, setOperativos] = useState([]);
  const [operativosCentrales, setOperativosCentrales] = useState([]);
  const [kpis, setKpis] = useState({});
  const [stats, setStats] = useState({});
  const [aseoCasos, setAseoCasos] = useState([]);
  const [aseoResumen, setAseoResumen] = useState(null);
  const [loading, setLoading] = useState(true);
  const [modalActivo, setModalActivo] = useState(null);
  const [modalAsignar, setModalAsignar] = useState(false);
  const [detalleGlobal, setDetalleGlobal] = useState(null); // resultado elegido en el buscador global
  const [clustering, setClustering] = useState(false);
  const [resultadoClustering, setResultadoClustering] = useState(null);
  const cargarDatos = useCallback(async () => {
    try {
      const [rSol, rDes, rCam, rOpe, rKpi, rOC, rSt, rVis, rAseoC, rAseoR] = await Promise.all([
        fetch(`${API_URL}/api/solicitudes`),
        fetch(`${API_URL}/api/desmalezados`),
        fetch(`${API_URL}/api/caminos`),
        fetch(`${API_URL}/api/operativos-conjuntos`),
        fetch(`${API_URL}/api/dashboard/kpis`),
        fetch(`${API_URL}/api/operativos-centrales`),
        fetch(`${API_URL}/api/estadisticas`),
        fetch(`${API_URL}/api/visitas`),
        fetch(`${API_URL}/api/aseo/casos`),
        fetch(`${API_URL}/api/aseo/resumen`),
      ]);
      if (rSol.ok) { const d=await rSol.json(); setSolicitudes(d.solicitudes||[]); }
      if (rVis.ok) { const d=await rVis.json(); setVisitas(d.visitas||[]); }
      if (rDes.ok) { const d=await rDes.json(); setDesmalezados(d.desmalezados||[]); }
      if (rCam.ok) { const d=await rCam.json(); setCaminos(d.caminos||[]); }
      if (rOpe.ok) { const d=await rOpe.json(); setOperativos(d.operativos||[]); }
      if (rKpi.ok) { const d=await rKpi.json(); setKpis(d); }
      if (rOC.ok)  { const d=await rOC.json();  setOperativosCentrales(d.operativos_centrales||[]); }
      if (rSt.ok)  { const d=await rSt.json();  setStats(d); }
      if (rAseoC && rAseoC.ok) { const d=await rAseoC.json(); setAseoCasos(d.casos||[]); }
      if (rAseoR && rAseoR.ok) { const d=await rAseoR.json(); setAseoResumen(d); }
    } catch(err) { console.error("Error:", err); }
    setLoading(false);
  }, []);
  useEffect(() => { if (usuario) cargarDatos(); }, [cargarDatos, usuario]);
  const [idsAsignar, setIdsAsignar] = useState(null); // null = todas las pendientes; [ids] = caso especial
  const handleAsignarBatea = (ids) => { setIdsAsignar(Array.isArray(ids) ? ids : null); setModalAsignar(true); };
  const handleConfirmarAsignacion = useCallback(async (diasUso, fechaInicio) => {
    setModalAsignar(false);
    setClustering(true);
    try {
      const res = await fetch(`${API_URL}/api/clustering/ejecutar`, {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({ radio_metros:100, dias_uso:diasUso, fecha_inicio:fechaInicio, solicitud_ids: idsAsignar })
      });
      const data = await res.json();
      if (res.ok) { setResultadoClustering(data); await cargarDatos(); }
      else alert("❌ Error: "+(data.detail||"Error desconocido"));
    } catch { alert("❌ Error de conexión"); }
    setClustering(false);
  }, [cargarDatos, idsAsignar]);
  const [vecinoPrelleno, setVecinoPrelleno] = useState(null);
  const handleGuardar = async (data) => {
    setModalActivo(null);
    // Si viene señal para abrir otro servicio con datos prellenados
    if (data?._abrirDesmalezado) {
      setVecinoPrelleno(data._abrirDesmalezado);
      setModalActivo("desmalezado");
    } else if (data?._abrirCamino) {
      setVecinoPrelleno(data._abrirCamino);
      setModalActivo("camino");
    } else {
      setVecinoPrelleno(null);
    }
    await cargarDatos();
  };
  const renderView = () => {
    switch(activeView) {
      case "dashboard":    return <ViewDashboard kpis={kpis} stats={stats} setActiveView={setActiveView} solicitudes={solicitudes} desmalezados={desmalezados} caminos={caminos} visitas={visitas} aseoCasos={aseoCasos} aseoResumen={aseoResumen} />;
      case "visitas":      return <ViewVisitas visitas={visitas} onNueva={()=>setModalActivo("visita")} loading={loading} onRecargar={cargarDatos} />;
      case "bateas":       return <ViewBateas solicitudes={solicitudes} onNueva={()=>setModalActivo("batea")} loading={loading} onAsignarBatea={handleAsignarBatea} clustering={clustering} onRecargar={cargarDatos} />;
      case "desmalezados": return <ViewDesmalezados desmalezados={desmalezados} onNuevo={()=>setModalActivo("desmalezado")} loading={loading} onRecargar={cargarDatos} />;
      case "caminos":      return <ViewCaminos caminos={caminos} onNuevo={()=>setModalActivo("camino")} loading={loading} onRecargar={cargarDatos} />;
      case "operativos":   return <ViewOperativos operativos={operativos} solicitudes={solicitudes} desmalezados={desmalezados} loading={loading} onRecargar={cargarDatos} />;
      case "op_central":   return <ViewOperativoCentral operativos={operativosCentrales} loading={loading} onRecargar={cargarDatos} />;
      case "mapa":         return <ViewMapa solicitudes={solicitudes} desmalezados={desmalezados} caminos={caminos} operativos={operativos} visitas={visitas} aseoCasos={aseoCasos} />;
      case "alertas":      return <ViewAlertas solicitudes={solicitudes} desmalezados={desmalezados} caminos={caminos} />;
      case "aseo":         return <ViewAseo usuario={usuario} />;
      case "secretario":   return <ViewSecretario />;
      case "usuarios":     return usuario?.rol === "admin" ? <ViewUsuariosBC yo={usuario} /> : null;
      case "reportes":     return <ViewReportes solicitudes={solicitudes} desmalezados={desmalezados} caminos={caminos} operativos={operativos} operativosCentrales={operativosCentrales} visitas={visitas} />;
      default: return <div style={{ padding:40, textAlign:"center", color:"#888" }}><div style={{ fontSize:48, marginBottom:16 }}>🚧</div><h2>Módulo en desarrollo</h2></div>;
    }
  };
  if (!usuario) return <LoginBC onIngresar={(u) => { setUsuario(u); setActiveView("dashboard"); setLoading(true); }} />;
  return (
    <div style={{ display:"flex", minHeight:"100vh", background:C.fondo, fontFamily:"-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" }}>
      <style>{`* { box-sizing:border-box; } .leaflet-container { z-index:1; } @keyframes pulse { 0%,100% { opacity:1; } 50% { opacity:.6; } }`}</style>
      <Sidebar activeView={activeView} setActiveView={setActiveView} usuario={usuario} onSalir={salir} onClave={()=>setModalClave(true)} />
      <main style={{ flex:1, overflow:"auto", display:"flex", flexDirection:"column" }}>
        <div style={{ padding:"12px 28px", background:"#FFF", borderBottom:"1px solid #E0E0E0", position:"relative", zIndex:1500 }}>
          <BuscadorGlobal
            solicitudes={solicitudes} desmalezados={desmalezados} caminos={caminos} visitas={visitas} operativosCentrales={operativosCentrales}
            onSeleccionar={(res)=>{ if (res.tipo==="op_central") setActiveView("op_central"); else setDetalleGlobal(res); }}
          />
        </div>
        {renderView()}
      </main>
      {detalleGlobal && (detalleGlobal.tipo==="batea"
        ? <ModalDetalleSolicitud solicitud={detalleGlobal.registro} onClose={()=>setDetalleGlobal(null)} />
        : <ModalDetalleGenerico tipo={detalleGlobal.tipo} registro={detalleGlobal.registro} onClose={()=>setDetalleGlobal(null)} />
      )}
      {modalActivo==="visita"      && <ModalVisita      onClose={()=>setModalActivo(null)} onGuardar={handleGuardar} />}
      {modalActivo==="batea"       && <ModalBatea       onClose={()=>setModalActivo(null)} onGuardar={handleGuardar} vecinoPrelleno={vecinoPrelleno} />}
      {modalActivo==="desmalezado" && <ModalDesmalezado onClose={()=>setModalActivo(null)} onGuardar={handleGuardar} vecinoPrelleno={vecinoPrelleno} />}
      {modalActivo==="camino"      && <ModalCamino      onClose={()=>setModalActivo(null)} onGuardar={handleGuardar} vecinoPrelleno={vecinoPrelleno} />}
      {modalAsignar && <ModalAsignarBatea ids={idsAsignar} onClose={()=>setModalAsignar(false)} onConfirmar={handleConfirmarAsignacion} />}
      {modalClave && <ModalClaveBC onClose={()=>setModalClave(false)} />}
      {resultadoClustering && <ModalClusteringResultado resultado={resultadoClustering} onClose={()=>setResultadoClustering(null)} />}
    </div>
  );
}
