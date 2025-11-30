import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, signInWithCustomToken, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot, addDoc, query, orderBy, where, updateDoc, getDocs } from 'firebase/firestore';

// --- CONFIGURACIÓN DE FIREBASE ---
//const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';
// CORREGIDO: Se usa __firebase_config en lugar de __firebase_firebaseConfig
//const firebaseConfig = typeof __firebase_config !== 'undefined' ? JSON.parse(__firebase_config) : {};

// --- CONFIGURACIÓN DE FIREBASE ---
const appId = "mi-app-flota";

// ATENCIÓN: Debes reemplazar esto con tus credenciales reales de Firebase Console
const firebaseConfig = {
  apiKey: "PON_AQUI_TU_API_KEY",
  authDomain: "TU_PROYECTO.firebaseapp.com",
  projectId: "TU_PROYECTO_ID",
  storageBucket: "TU_PROYECTO.appspot.com",
  messagingSenderId: "TU_SENDER_ID",
  appId: "TU_APP_ID"
};

const initialToken = typeof __initial_auth_token !== 'undefined' ? __initial_auth_token : null;

// --- Constantes de Colecciones ---
const VEHICULOS_COLLECTION_PATH = `/artifacts/${appId}/public/data/vehiculos_flota`;
const OPERADORES_COLLECTION_PATH = `/artifacts/${appId}/public/data/operadores_flota`;
const REGISTRO_COLLECTION_PATH = `/artifacts/${appId}/public/data/registros_consumo`; 
const JORNADAS_COLLECTION_PATH = `/artifacts/${appId}/public/data/jornadas_operador`; 
const INVENTARIO_COMBUSTIBLE_LOG_PATH = `/artifacts/${appId}/public/data/inventario_combustible_log`;

// ----------------------------------------------------------------------------------
// LÓGICA COMPARTIDA
// ----------------------------------------------------------------------------------

let db;
let auth;

const initializeFb = () => {
  try {
    const app = initializeApp(firebaseConfig);
    db = getFirestore(app);
    auth = getAuth(app);
  } catch (error) {
    console.error("Error inicializando Firebase:", error);
  }
};

initializeFb();

const useAuth = () => {
  const [userId, setUserId] = useState(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [authError, setAuthError] = useState(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setUserId(user.uid);
        setIsAuthReady(true);
      } else {
        try {
          if (initialToken) {
            await signInWithCustomToken(auth, initialToken);
          } else {
            await signInAnonymously(auth);
          }
        } catch (error) {
          console.error("Error de autenticación:", error);
          setAuthError(error.message);
          setIsAuthReady(true);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  return { userId, isAuthReady, authError };
};

const Notification = ({ message, type, onClose }) => {
  if (!message) return null;
  const baseClasses = 'fixed top-5 right-5 z-50 p-4 rounded-lg shadow-lg flex items-center max-w-sm';
  const typeClasses = {
    success: 'bg-green-100 text-green-700',
    error: 'bg-red-100 text-red-700',
    warning: 'bg-yellow-100 text-yellow-700',
  };
  return (
    <div className={`${baseClasses} ${typeClasses[type] || 'bg-gray-100 text-gray-700'}`}>
      <span className="flex-grow">{message}</span>
      <button onClick={onClose} className="ml-4 p-1 rounded-full hover:bg-opacity-25 hover:bg-gray-500">✕</button>
    </div>
  );
};

const TabButton = ({ tabId, activeTab, setActiveTab, children }) => (
  <button
    onClick={() => setActiveTab(tabId)}
    className={`px-4 py-3 text-sm font-semibold transition-colors duration-150 whitespace-nowrap ${
      activeTab === tabId
        ? 'border-b-2 border-indigo-600 text-indigo-600'
        : 'border-b-2 border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
    }`}
  >
    {children}
  </button>
);

const formatEficienciaReal = (reg) => {
  if (!reg || !reg.gastoReal || !reg.horasTrabajadas) return "N/A";
  if (reg.horasTrabajadas <= 0) return "N/A (0 H)";
  const eficiencia = reg.gastoReal / reg.horasTrabajadas;
  return eficiencia.toFixed(2);
};

// ----------------------------------------------------------------------------------
// GESTIÓN DE INVENTARIO DE COMBUSTIBLE
// ----------------------------------------------------------------------------------
const InventarioCombustible = ({ db, userId, isAuthReady, loading, setLoading, errorMessage, setErrorMessage, inventarioLog, saldoPetroleo, saldoGasolina, setNotification }) => {
  const [form, setForm] = useState({ fecha: new Date().toISOString().split('T')[0], combustible: 'Petroleo', cantidad: '', documento: '', costo: '' });
  const handleChange = (e) => setForm(prev => ({ ...prev, [e.target.name]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!db || !userId) { setErrorMessage("BD no lista."); return; }
    const cantidadNum = parseFloat(form.cantidad);
    if (isNaN(cantidadNum) || cantidadNum <= 0) { setErrorMessage("La cantidad debe ser un número positivo."); return; }
    setLoading(true); setErrorMessage('');
    try {
      const data = {
        fecha: form.fecha, cantidad: cantidadNum, combustible: form.combustible,
        costo: parseFloat(form.costo) || 0, documento: form.documento || 'N/A',
        tipo: 'Compra', registradoPor: userId, registradoAt: Date.now()
      };
      await addDoc(collection(db, INVENTARIO_COMBUSTIBLE_LOG_PATH), data);
      setNotification({ type: 'success', message: `Compra de ${form.combustible} registrada.` });
      setForm({ fecha: new Date().toISOString().split('T')[0], combustible: 'Petroleo', cantidad: '', documento: '', costo: '' });
    } catch (error) { setErrorMessage(error.message); } finally { setLoading(false); }
  };

  const handleDeleteEntrada = async (logId, cantidad, tipoCombustible) => {
    if (!db || !window.confirm(`¿Eliminar compra?`)) return;
    setLoading(true);
    try {
      await deleteDoc(doc(db, INVENTARIO_COMBUSTIBLE_LOG_PATH, logId));
      setNotification({ type: 'warning', message: 'Compra eliminada.' });
    } catch (error) { setErrorMessage(error.message); } finally { setLoading(false); }
  };

  return (
    <div className="grid grid-cols-1 lg:col-span-3 gap-6">
      <section className="lg:col-span-1 space-y-6">
        <div className="grid grid-cols-2 gap-4">
            <div className="bg-blue-50 p-4 rounded-xl shadow border border-blue-200 text-center">
                <h3 className="text-xs font-bold text-blue-800 uppercase">Saldo Petróleo</h3>
                <p className={`text-2xl font-bold my-1 ${saldoPetroleo < 0 ? 'text-red-600' : 'text-blue-700'}`}>{saldoPetroleo.toFixed(2)}</p><span className="text-xs font-medium text-blue-600">Galones (G)</span>
            </div>
            <div className="bg-orange-50 p-4 rounded-xl shadow border border-orange-200 text-center">
                <h3 className="text-xs font-bold text-orange-800 uppercase">Saldo Gasolina</h3>
                <p className={`text-2xl font-bold my-1 ${saldoGasolina < 0 ? 'text-red-600' : 'text-orange-700'}`}>{saldoGasolina.toFixed(2)}</p><span className="text-xs font-medium text-orange-600">Litros (L)</span>
            </div>
        </div>
        <div className="bg-white p-6 rounded-xl shadow-lg">
          <h2 className="text-xl font-semibold mb-4">Registrar Compra</h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            <input type="date" name="fecha" value={form.fecha} onChange={handleChange} className="w-full p-2 border rounded" />
            <select name="combustible" value={form.combustible} onChange={handleChange} className="w-full p-2 border rounded"><option value="Petroleo">Petróleo (Diesel)</option><option value="Gasolina">Gasolina</option></select>
            <input type="number" name="cantidad" value={form.cantidad} onChange={handleChange} placeholder={`Cantidad (${form.combustible==='Gasolina'?'L':'G'})`} step="0.01" className="w-full p-2 border rounded" />
            <input type="number" name="costo" value={form.costo} onChange={handleChange} placeholder="Costo (Opcional)" step="0.01" className="w-full p-2 border rounded" />
            {/* CORRECCIÓN DE ETIQUETA: N° Documento -> Número de Documento */}
            <input type="text" name="documento" value={form.documento} onChange={handleChange} placeholder="Número de Documento" className="w-full p-2 border rounded" />
            <button type="submit" disabled={loading} className="w-full bg-green-600 text-white py-2 rounded font-bold">Registrar</button>
          </form>
        </div>
      </section>
      <section className="lg:col-span-2 bg-white p-6 rounded-xl shadow-lg">
        <h2 className="text-xl font-semibold mb-4">Historial Movimientos</h2>
        <div className="overflow-x-auto max-h-[500px]"><table className="min-w-full text-sm"><thead className="bg-gray-50 sticky top-0"><tr><th className="p-2 text-left">Fecha</th><th className="p-2 text-left">Tipo</th><th className="p-2 text-left">Cant.</th><th className="p-2 text-left">Detalle</th><th className="p-2"></th></tr></thead><tbody>
            {inventarioLog.map(log => {
                  const isCompra = log.tipo === 'Compra'; const isGas = log.combustible === 'Gasolina';
                  return ( <tr key={log.id} className="border-t"><td className="p-2">{log.fecha}</td><td className="p-2 font-semibold">{isCompra ? <span className="text-green-600">Compra</span> : <span className="text-red-600">Despacho</span>}<span className={`ml-1 text-xs rounded px-1 ${isGas?'bg-orange-100':'bg-blue-100'}`}>{isGas?'Gas':'Pet'}</span></td><td className={`p-2 font-bold ${isCompra ? 'text-green-600' : 'text-red-600'}`}>{isCompra?'+':''}{log.cantidad.toFixed(2)} {isGas?'L':'G'}</td><td className="p-2 text-gray-600">{isCompra ? log.documento : `${log.vehiculoPlaca}`}</td><td className="p-2 text-right">{isCompra && <button onClick={()=>handleDeleteEntrada(log.id, log.cantidad, log.combustible)} className="text-red-600 hover:text-red-800">X</button>}</td></tr> );
            })}</tbody></table></div>
      </section>
    </div>
  );
};

// ----------------------------------------------------------------------------------
// CRUD DE VEHÍCULOS (CORRECCIÓN: ELIMINAR SELECTOR DE MEDICIÓN)
// ----------------------------------------------------------------------------------
const VehiculoCRUD = ({ db, userId, isAuthReady, loading, setLoading, errorMessage, setErrorMessage, vehiculos }) => {
  const [form, setForm] = useState({ placa: '', nombre: '', tipo: '', tipoEquipo: '', combustible: '', marca: '', serie: '', propietario: '', consumoHora: '', capacidadTanque: '', alertaMinimo: '', medicion: 'horometro' });
  const [currentVehiculo, setCurrentVehiculo] = useState(null);
  let placaLabel = "ID (Placa/Código)";
  if (form.tipoEquipo === 'mayor') placaLabel = "Placa (Obligatorio)";
  else if (form.tipoEquipo === 'menor') placaLabel = "Código Interno";
  const handleChange = (e) => setForm(prev => ({ ...prev, [e.target.name]: e.target.value }));
  const handleEdit = (v) => { setCurrentVehiculo(v); setForm(v); };
  const handleClear = () => { setCurrentVehiculo(null); setForm({ placa: '', nombre: '', tipo: '', tipoEquipo: '', combustible: '', marca: '', serie: '', propietario: '', consumoHora: '', capacidadTanque: '', alertaMinimo: '', medicion: 'horometro' }); };
  
  const handleSubmit = async (e) => { 
    e.preventDefault(); 
    if (!db || !isAuthReady) { setErrorMessage("BD no lista."); return; } 
    setLoading(true); setErrorMessage(''); 
    try { 
      const { placa, nombre, tipo, tipoEquipo, combustible, consumoHora, capacidadTanque, alertaMinimo } = form; 
      if (!placa || !nombre || !tipo || !consumoHora || !capacidadTanque || !alertaMinimo || !tipoEquipo || !combustible) throw new Error("Campos vacíos."); 
      
      const data = { 
        ...form, 
        placa: form.placa.toUpperCase(), 
        consumoHora: parseFloat(consumoHora), 
        capacidadTanque: parseFloat(capacidadTanque), 
        alertaMinimo: parseFloat(alertaMinimo), 
        medicion: 'horometro', // Se fuerza a 'horometro'
        updatedBy: userId, 
        updatedAt: Date.now() 
      }; 
      
      await setDoc(doc(db, VEHICULOS_COLLECTION_PATH, data.placa), data, { merge: true }); 
      handleClear(); 
    } catch (error) { setErrorMessage(error.message); } finally { setLoading(false); } 
  };
  
  const handleDelete = async (placa) => { if (!db || !window.confirm(`¿Eliminar ${placa}?`)) return; setLoading(true); try { await deleteDoc(doc(db, VEHICULOS_COLLECTION_PATH, placa)); } catch (error) { setErrorMessage(error.message); } finally { setLoading(false); } };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <section className="lg:col-span-1 bg-white p-6 rounded-xl shadow-lg">
        <h2 className="text-xl font-semibold mb-4">{currentVehiculo ? 'Editar' : 'Agregar'} Máquina</h2>
        <form onSubmit={handleSubmit} className="space-y-3">
          <select name="tipoEquipo" value={form.tipoEquipo} onChange={handleChange} className="w-full p-2 border rounded"><option value="">Tipo Equipo...</option><option value="mayor">Mayor</option><option value="menor">Menor</option></select>
          <select name="combustible" value={form.combustible} onChange={handleChange} className="w-full p-2 border rounded"><option value="">Combustible...</option><option value="Petroleo">Petróleo</option><option value="Gasolina">Gasolina</option></select>
          <input type="text" name="placa" value={form.placa} onChange={handleChange} disabled={!!currentVehiculo} placeholder={placaLabel} className="w-full p-2 border rounded" />
          <input type="text" name="nombre" value={form.nombre} onChange={handleChange} placeholder="Nombre" className="w-full p-2 border rounded" />
          <input type="text" name="marca" value={form.marca} onChange={handleChange} placeholder="Marca" className="w-full p-2 border rounded" />
          <input type="text" name="serie" value={form.serie} onChange={handleChange} placeholder="Serie" className="w-full p-2 border rounded" />
          <input type="text" name="propietario" value={form.propietario} onChange={handleChange} placeholder="Propietario" className="w-full p-2 border rounded" />
          <select name="tipo" value={form.tipo} onChange={handleChange} className="w-full p-2 border rounded"><option value="">Línea...</option><option value="Línea Amarilla">Línea Amarilla</option><option value="Línea Blanca">Línea Blanca</option></select>
          <input type="number" name="consumoHora" value={form.consumoHora} onChange={handleChange} placeholder="Consumo Teórico" step="0.01" className="w-full p-2 border rounded" />
          <input type="number" name="capacidadTanque" value={form.capacidadTanque} onChange={handleChange} placeholder="Capacidad Tanque" step="0.01" className="w-full p-2 border rounded" />
          <input type="number" name="alertaMinimo" value={form.alertaMinimo} onChange={handleChange} placeholder="Alerta Mínimo" step="0.01" className="w-full p-2 border rounded" />
          
          {/* SE ELIMINA EL SELECTOR DE MEDICIÓN */}
          <div className="text-xs text-gray-500 bg-gray-100 p-2 rounded">
              Método de medición: Horómetro (Fijo)
          </div>

          <div className="flex gap-2"><button type="submit" className="flex-1 bg-indigo-600 text-white p-2 rounded">{currentVehiculo ? 'Actualizar' : 'Guardar'}</button>{currentVehiculo && <button type="button" onClick={handleClear} className="bg-gray-200 p-2 rounded">Cancelar</button>}</div>
        </form>
      </section>
      <section className="lg:col-span-2 bg-white p-6 rounded-xl shadow-lg">
        <h2 className="text-xl font-semibold mb-4">Listado ({vehiculos.length})</h2>
        <div className="overflow-x-auto"><table className="min-w-full text-sm"><thead className="bg-gray-50"><tr><th className="p-2 text-left">ID</th><th className="p-2 text-left">Nombre</th><th className="p-2 text-left">Comb.</th><th className="p-2 text-left">Línea</th><th className="p-2">G/H</th><th className="p-2">Tanque</th><th className="p-2"></th></tr></thead><tbody>{vehiculos.map(v=><tr key={v.placa} className="border-t"><td className="p-2 font-medium">{v.placa}</td><td className="p-2">{v.nombre}</td><td className="p-2">{v.combustible}</td><td className="p-2">{v.tipo}</td><td className="p-2">{v.consumoHora}</td><td className="p-2">{v.capacidadTanque}</td><td className="p-2 text-right"><button onClick={()=>handleEdit(v)} className="text-indigo-600 mr-2">Edit</button><button onClick={()=>handleDelete(v.placa)} className="text-red-600">X</button></td></tr>)}</tbody></table></div>
      </section>
    </div>
  );
};

// ----------------------------------------------------------------------------------
// CRUD DE OPERADORES
// ----------------------------------------------------------------------------------
const OperadorCRUD = ({ db, userId, isAuthReady, loading, setLoading, errorMessage, setErrorMessage, operadores }) => {
    const [form, setForm] = useState({ dni: '', nombre: '', tipo: 'Operador', estado: 'Activo' });
    const [currentOperador, setCurrentOperador] = useState(null);
    const handleChange = (e) => { const { name, value } = e.target; setForm(prev => ({ ...prev, [name]: value })); };
    const handleEdit = (op) => { setCurrentOperador(op); setForm({ ...op, estado: op.estado || 'Activo' }); };
    const handleClear = () => { setCurrentOperador(null); setForm({ dni: '', nombre: '', tipo: 'Operador', estado: 'Activo' }); };
    const handleSubmit = async (e) => { e.preventDefault(); if (!db || !isAuthReady) { setErrorMessage("BD no lista."); return; } setLoading(true); try { const { dni, nombre, tipo } = form; if (!dni || !nombre || !tipo) throw new Error("Campos vacíos."); const data = { ...form, updatedBy: userId, updatedAt: Date.now() }; await setDoc(doc(db, OPERADORES_COLLECTION_PATH, data.dni), data, { merge: true }); handleClear(); } catch (error) { setErrorMessage(error.message); } finally { setLoading(false); } };
    const handleDelete = async (dni) => { if(!db || !window.confirm("¿Eliminar?")) return; setLoading(true); try { await deleteDoc(doc(db, OPERADORES_COLLECTION_PATH, dni)); } catch(e) { setErrorMessage(e.message); } finally { setLoading(false); } };

    return (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-1 bg-white p-6 rounded-xl shadow-lg">
            <h2 className="text-xl font-semibold mb-4">{currentOperador ? 'Editar' : 'Agregar'} Personal</h2>
            <form onSubmit={handleSubmit} className="space-y-3">
                <input className="w-full p-2 border rounded" placeholder="DNI" name="dni" value={form.dni} onChange={handleChange} disabled={!!currentOperador} />
                <input className="w-full p-2 border rounded" placeholder="Nombre" name="nombre" value={form.nombre} onChange={handleChange} />
                <select className="w-full p-2 border rounded" name="tipo" value={form.tipo} onChange={handleChange}><option>Operador</option><option>Supervisor</option><option>Administrador</option></select>
                <select className="w-full p-2 border rounded" name="estado" value={form.estado} onChange={handleChange}><option>Activo</option><option>Inactivo</option></select>
                <div className="flex gap-2"><button className="flex-1 bg-indigo-600 text-white p-2 rounded" type="submit">{currentOperador ? 'Actualizar' : 'Guardar'}</button>{currentOperador && <button type="button" onClick={handleClear} className="p-2 bg-gray-200 rounded">Cancelar</button>}</div>
            </form>
        </section>
        <section className="lg:col-span-2 bg-white p-6 rounded-xl shadow-lg">
            <div className="overflow-x-auto"><table className="min-w-full text-sm"><thead className="bg-gray-50"><tr><th className="p-2 text-left">DNI</th><th className="p-2 text-left">Nombre</th><th className="p-2 text-left">Rol</th><th className="p-2 text-center">Estado</th><th className="p-2"></th></tr></thead><tbody>{operadores.map(op => (<tr key={op.dni} className="border-t"><td className="p-2">{op.dni}</td><td className="p-2">{op.nombre}</td><td className="p-2">{op.tipo}</td><td className="p-2 text-center"><span className={`px-2 text-xs rounded-full ${op.estado==='Inactivo'?'bg-red-100 text-red-800':'bg-green-100 text-green-800'}`}>{op.estado}</span></td><td className="p-2 text-right"><button onClick={()=>handleEdit(op)} className="text-indigo-600 mr-2">Edit</button><button onClick={()=>handleDelete(op.dni)} className="text-red-600">X</button></td></tr>))}</tbody></table></div>
        </section>
      </div>
    );
};

// ----------------------------------------------------------------------------------
// ASIGNAR JORNADA
// ----------------------------------------------------------------------------------
const AsignarJornada = ({ db, userId, isAuthReady, loading, setLoading, errorMessage, setErrorMessage, vehiculos, operadores, setNotification, saldoPetroleo, saldoGasolina }) => {
  const [jornadasHoy, setJornadasHoy] = useState([]);
  const [form, setForm] = useState({ fecha: new Date().toISOString().split('T')[0], operadorDNI: '', vehiculoPlaca: '', galonesSuministrados: '' });
  const [selectedVehiculo, setSelectedVehiculo] = useState(null);

  useEffect(() => {
    if (!db || !isAuthReady) return;
    setLoading(true);
    const today = new Date().toISOString().split('T')[0];
    const q = query(collection(db, JORNADAS_COLLECTION_PATH), where("fecha", ">=", today));
    const unsubscribe = onSnapshot(q, (s) => { setJornadasHoy(s.docs.map(d => ({id: d.id, ...d.data()})).filter(j => j.fecha === today)); setLoading(false); });
    return () => unsubscribe();
  }, [db, isAuthReady, setLoading]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm(prev => ({ ...prev, [name]: value }));
    if (name === 'vehiculoPlaca') { const v = vehiculos.find(veh => veh.placa === value); setSelectedVehiculo(v); }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!db || !userId) { setErrorMessage("BD no lista."); return; }
    const { fecha, operadorDNI, vehiculoPlaca, galonesSuministrados } = form;
    const cantidad = parseFloat(galonesSuministrados) || 0;
    if (!fecha || !operadorDNI || !vehiculoPlaca) { setErrorMessage("Campos incompletos."); return; }
    
    const vehiculo = vehiculos.find(v => v.placa === vehiculoPlaca);
    const operador = operadores.find(o => o.dni === operadorDNI);
    const tipoCombustible = vehiculo.combustible || 'Petroleo';
    const saldoDisponible = tipoCombustible === 'Gasolina' ? saldoGasolina : saldoPetroleo;
    const unidad = tipoCombustible === 'Gasolina' ? 'Litros' : 'Galones';
    
    if (cantidad > saldoDisponible) { setErrorMessage(`Error: Saldo insuficiente de ${tipoCombustible}. Disponible: ${saldoDisponible.toFixed(2)} ${unidad}.`); return; }

    setLoading(true); setErrorMessage('');
    try {
        const dataJornada = { fecha, operadorDNI, operadorNombre: operador.nombre, vehiculoPlaca, vehiculoNombre: vehiculo.nombre, galonesSuministrados: cantidad, tipoMedicion: vehiculo.medicion, tipoCombustible: tipoCombustible, procesadoHoras: false, procesadoConsumo: false, asignadoPor: userId, asignadoAt: Date.now() };
        const jornadaDocRef = await addDoc(collection(db, JORNADAS_COLLECTION_PATH), dataJornada);
        if (cantidad > 0) {
            const dataInv = { fecha: dataJornada.fecha, cantidad: -cantidad, combustible: tipoCombustible, tipo: 'Despacho', vehiculoPlaca, operadorNombre: operador.nombre, jornadaId: jornadaDocRef.id, registradoPor: userId, registradoAt: Date.now() };
            await addDoc(collection(db, INVENTARIO_COMBUSTIBLE_LOG_PATH), dataInv);
        }
        setNotification({ type: 'success', message: 'Jornada asignada.' });
        setForm(prev => ({ ...prev, operadorDNI: '', vehiculoPlaca: '', galonesSuministrados: '' }));
        setSelectedVehiculo(null);
    } catch(e) { setErrorMessage(e.message); } finally { setLoading(false); }
  };
  
  const handleDelete = async (id) => {
    if(!window.confirm("¿Eliminar jornada?")) return; setLoading(true);
    try {
        const jornada = jornadasHoy.find(j => j.id === id);
        await deleteDoc(doc(db, JORNADAS_COLLECTION_PATH, id));
        if(jornada.galonesSuministrados > 0) {
            const q = query(collection(db, INVENTARIO_COMBUSTIBLE_LOG_PATH), where("jornadaId", "==", id));
            const snaps = await getDocs(q);
            snaps.forEach(async (d) => await deleteDoc(doc(db, INVENTARIO_COMBUSTIBLE_LOG_PATH, d.id)));
        }
        setNotification({type:'warning', message:'Eliminado.'});
    } catch(e) { setErrorMessage(e.message); } finally { setLoading(false); }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <section className="lg:col-span-1 bg-white p-6 rounded-xl shadow-lg">
        <h2 className="text-xl font-semibold mb-4">Asignar Jornada</h2>
        <div className="grid grid-cols-2 gap-2 mb-4"><div className="p-2 bg-blue-50 border border-blue-200 rounded text-center"><div className="text-xs text-blue-700">Petróleo</div><div className="font-bold text-blue-800">{saldoPetroleo.toFixed(1)} G</div></div><div className="p-2 bg-orange-50 border border-orange-200 rounded text-center"><div className="text-xs text-orange-700">Gasolina</div><div className="font-bold text-orange-800">{saldoGasolina.toFixed(1)} L</div></div></div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <input type="date" name="fecha" value={form.fecha} onChange={handleChange} className="w-full p-3 border rounded-lg" />
          <select name="operadorDNI" value={form.operadorDNI} onChange={handleChange} className="w-full p-3 border rounded-lg"><option value="">Operador...</option>{operadores.filter(op=>op.estado!=='Inactivo').map(op=><option key={op.dni} value={op.dni}>{op.nombre}</option>)}</select>
          <select name="vehiculoPlaca" value={form.vehiculoPlaca} onChange={handleChange} className="w-full p-3 border rounded-lg"><option value="">Máquina...</option>{vehiculos.map(v=><option key={v.placa} value={v.placa}>{v.placa} - {v.nombre}</option>)}</select>
          <div><label className="block text-xs font-medium text-gray-500 mb-1">Reabastecimiento {selectedVehiculo ? (selectedVehiculo.combustible === 'Gasolina' ? '(Litros)' : '(Galones)') : ''}</label><input type="number" name="galonesSuministrados" value={form.galonesSuministrados} onChange={handleChange} placeholder="Cantidad" step="0.01" className="w-full p-3 border rounded-lg" /></div>
          <button type="submit" disabled={loading} className="w-full py-3 bg-blue-600 text-white rounded-lg font-bold hover:bg-blue-700">Asignar</button>
        </form>
      </section>
      <section className="lg:col-span-2 bg-white p-6 rounded-xl shadow-lg">
        <h2 className="text-xl font-semibold mb-4">Asignaciones Hoy</h2>
        <div className="overflow-x-auto"><table className="min-w-full text-sm"><thead className="bg-gray-50"><tr><th className="p-2 text-left">Máquina</th><th className="p-2 text-left">Operador</th><th className="p-2 text-left">Reabast.</th><th className="p-2 text-left">Estado</th><th className="p-2"></th></tr></thead><tbody>{jornadasHoy.map(j => (<tr key={j.id} className="border-t"><td className="p-2">{j.vehiculoPlaca}</td><td className="p-2">{j.operadorNombre}</td><td className="p-2">{j.galonesSuministrados} {j.tipoCombustible === 'Gasolina' ? 'L' : 'G'}</td><td className={`p-2 font-bold ${j.procesadoConsumo?'text-green-600':'text-yellow-600'}`}>{j.procesadoConsumo?'OK':'Pend.'}</td><td className="p-2 text-right">{!j.procesadoHoras && <button onClick={()=>handleDelete(j.id)} className="text-red-600">X</button>}</td></tr>))}</tbody></table></div>
      </section>
    </div>
  );
};

// ----------------------------------------------------------------------------------
// REGISTRAR HORAS (AJUSTADO: SOLO HORÓMETRO Y FLEXIBILIDAD DE DÍGITOS)
// ----------------------------------------------------------------------------------
const RegistrarHoras = ({ db, userId, isAuthReady, loading, setLoading, errorMessage, setErrorMessage, vehiculos, registros, setNotification }) => {
    const [pendingJornadas, setPendingJornadas] = useState([]);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [currentJornada, setCurrentJornada] = useState(null);
    // Usamos cadenas para la entrada, para luego parsear en el submit
    const [horometroForm, setHorometroForm] = useState({ inicial: '', final: '' }); 

    useEffect(() => {
        if (!db || !isAuthReady) return; setLoading(true);
        const q = query(collection(db, JORNADAS_COLLECTION_PATH), where("procesadoHoras", "==", false));
        const unsubscribe = onSnapshot(q, (s) => { setPendingJornadas(s.docs.map(d => ({id: d.id, ...d.data()})).sort((a,b)=>new Date(b.fecha)-new Date(a.fecha))); setLoading(false); });
        return () => unsubscribe();
    }, [db, isAuthReady, setLoading]);

    const handleOpenModal = (jornada) => {
        setCurrentJornada(jornada);
        const lastRecord = registros.find(r => r.vehiculoPlaca === jornada.vehiculoPlaca);
        const hInicial = lastRecord ? (lastRecord.horometroHoy ?? '') : '';
        const initialForm = { inicial: hInicial.toString(), final: '' }; // Aseguramos que sea string
        setHorometroForm(initialForm);
        setIsModalOpen(true);
    };
    
    const handleCloseModal = () => { setIsModalOpen(false); setCurrentJornada(null); };
    
    // CORRECCIÓN: Usamos type="text" para la entrada y permitimos cualquier caracter de entrada.
    const handleModalChange = (e) => {
        const { name, value } = e.target;
        setHorometroForm(prev => ({ ...prev, [name]: value }));
    };

    const crearRegistroConsumo = async (jornada, horasTrabajadas, dataHoras, tipoMedicionRegistrado) => {
        const vehiculo = vehiculos.find(v => v.placa === jornada.vehiculoPlaca);
        const registrosVehiculo = registros.filter(r => r.vehiculoPlaca === jornada.vehiculoPlaca).sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
        const lastRecord = registrosVehiculo[0];
        const { consumoHora, capacidadTanque, alertaMinimo } = vehiculo;
        
        const gManana = lastRecord ? (lastRecord.dejaTarde || 0) : 0; 
        const gSuministrados = jornada.galonesSuministrados || 0;     
        const combustibleDisponible = gManana + gSuministrados;       
        const consumoTeorico = horasTrabajadas * (consumoHora || 0);
        const consumoConMargen = consumoTeorico * 1.05; 
        const limiteFisico = Math.min(capacidadTanque || 9999, combustibleDisponible);
        const gastoReal = Math.min(consumoConMargen, limiteFisico);
        const gTarde = combustibleDisponible - gastoReal; 

        // --- LÓGICA DE ALERTA ---
        const ALERTA_AMARILLA = (alertaMinimo || 0);
        const ALERTA_ROJA = ALERTA_AMARILLA * 3;

        let alerts = [];
        const unidad = jornada.tipoCombustible === 'Gasolina' ? 'L' : 'G';
        
        // 1. Alerta de Sobrellenado (Capacidad Máxima)
        if (capacidadTanque > 0 && combustibleDisponible > capacidadTanque) {
             alerts.push({ type: 'Max', msg: `SOBRELLENADO: Exceso ${(combustibleDisponible - capacidadTanque).toFixed(2)} ${unidad}.` });
        }

        // 2. Alerta de Nivel Bajo (Crítica: ROJA)
        if (alertaMinimo > 0 && gTarde <= ALERTA_ROJA) {
             alerts.push({ type: 'MinR', msg: `NIVEL ROJO: Saldo ${gTarde.toFixed(2)} ${unidad} es menor o igual a 3X Mínimo (${ALERTA_ROJA.toFixed(2)} ${unidad}).` });
        } 
        // 3. Alerta de Nivel Bajo (Advertencia: AMARILLA) - Solo si no es ROJA y es menor al mínimo.
        else if (alertaMinimo > 0 && gTarde <= ALERTA_AMARILLA) {
             alerts.push({ type: 'MinA', msg: `NIVEL AMARILLO: Saldo ${gTarde.toFixed(2)} ${unidad} es menor o igual a Mínimo (${ALERTA_AMARILLA.toFixed(2)} ${unidad}).` });
        }
        
        if (alerts.length) {
            // Mostrar todas las alertas en la notificación principal
            const notificationMessage = alerts.map(a => a.msg).join(' | ');
            setNotification({ type: 'warning', message: `ALERTA (${jornada.vehiculoPlaca}): ${notificationMessage}` });
        }
        
        // Guardar la lógica de alertas en el registro
        const registroAlerts = alerts.map(a => a.type);

        const data = {
            jornadaId: jornada.id, fecha: jornada.fecha, operadorDNI: jornada.operadorDNI, operadorNombre: jornada.operadorNombre, vehiculoPlaca: jornada.vehiculoPlaca, vehiculoNombre: jornada.vehiculoNombre, vehiculoConsumoHora: consumoHora, vehiculoCapacidadTanque: capacidadTanque, vehiculoAlertaMinimo: alertaMinimo, vehiculoCombustible: jornada.tipoCombustible,
            horasTrabajadas, horometroAyer: lastRecord ? lastRecord.horometroHoy : null, horometroHoy: dataHoras.horometroFinal || null, horaInicio: dataHoras.horaInicio || null, horaFin: dataHoras.horaFin || null,
            recibidoManana: gManana, galonesSuministrados: gSuministrados, dejaTarde: gTarde, gastoTeorico: consumoTeorico, gastoReal: gastoReal, tipoMedicionRegistrado, fechaRegistro: Date.now(), registradoPor: userId,
            alerts: registroAlerts // Guardamos las alertas para los reportes
        };
        await addDoc(collection(db, REGISTRO_COLLECTION_PATH), data);
    };

    // Función auxiliar para normalizar y validar números
    const normalizeAndParse = (value) => {
        // Reemplazar coma por punto (para estandarizar decimales)
        const normalized = value.replace(/,/g, '.');
        // Patrón que permite cualquier cantidad de dígitos antes del punto, y hasta 2 decimales
        // Se relaja la validación para permitir números grandes sin límite de 4 dígitos
        const regex = /^\d+(\.\d{1,2})?$/; 
        
        // Si el campo está vacío, es inválido
        if (value.trim() === '') {
             return { valid: false, message: "El campo no puede estar vacío." };
        }
        
        if (!regex.test(normalized)) {
            return { valid: false, message: "Use solo números enteros o decimales (máx. 2 decimales, use punto o coma)." };
        }
        
        const num = parseFloat(normalized);
        if (isNaN(num)) {
            return { valid: false, message: "El valor ingresado no es un número válido." };
        }
        
        return { valid: true, value: num };
    };

    const handleModalSubmit = async (e) => {
        e.preventDefault();
        
        const resultInicial = normalizeAndParse(horometroForm.inicial);
        const resultFinal = normalizeAndParse(horometroForm.final);
        
        // Validación estricta solo en el submit, permitiendo escritura libre en el input text
        if (!resultInicial.valid) { setErrorMessage("Horómetro Inicial: " + resultInicial.message); return; }
        if (!resultFinal.valid) { setErrorMessage("Horómetro Final: " + resultFinal.message); return; }
        
        const hInicial = resultInicial.value;
        const hFinal = resultFinal.value;
             
        if (hFinal <= hInicial) { setErrorMessage("El valor final debe ser mayor que el inicial."); return; }
             
        const horasCalculadas = hFinal - hInicial;
        const dataHoras = { horometroInicial: hInicial, horometroFinal: hFinal };
        
        if(horasCalculadas <= 0) { setErrorMessage("Horas inválidas"); return; }
        
        try {
            await updateDoc(doc(db, JORNADAS_COLLECTION_PATH, currentJornada.id), { ...dataHoras, horasCalculadas, procesadoHoras: true, tipoMedicionRegistrado: 'horometro' });
            await crearRegistroConsumo(currentJornada, horasCalculadas, dataHoras, 'horometro');
            await updateDoc(doc(db, JORNADAS_COLLECTION_PATH, currentJornada.id), { procesadoConsumo: true });
            setNotification({type:'success', message:'Registrado.'}); handleCloseModal();
        } catch(e) { setErrorMessage(e.message); }
    };

    return (
        <>
        <section className="bg-white p-6 rounded-xl shadow-lg"><h2 className="text-xl font-semibold mb-4">Jornadas Pendientes</h2>
        <div className="overflow-x-auto"><table className="min-w-full text-sm"><thead><tr><th className="p-2">Fecha</th><th className="p-2">Máquina</th><th className="p-2">Operador</th><th className="p-2">Acción</th></tr></thead><tbody>{pendingJornadas.map(j=><tr key={j.id} className="border-t"><td className="p-2">{j.fecha}</td><td className="p-2">{j.vehiculoPlaca}</td><td className="p-2">{j.operadorNombre}</td><td className="p-2"><button onClick={()=>handleOpenModal(j)} className="bg-green-600 text-white px-3 py-1 rounded">Registrar</button></td></tr>)}</tbody></table></div>
        </section>
        {isModalOpen && (
            <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
                <div className="bg-white p-6 rounded-lg w-96">
                    <h3 className="text-lg font-bold mb-4">Registrar Horómetro</h3>
                    <form onSubmit={handleModalSubmit} className="space-y-3">
                        {/* Horómetro Inicial: Usando type="text" para evitar el bloqueo del navegador al escribir dígitos grandes o comas */}
                        <input 
                            type="text" 
                            name="inicial" 
                            placeholder="Horómetro Inicial (Ej: 8539.99)" 
                            value={horometroForm.inicial} 
                            onChange={handleModalChange} 
                            className="w-full border p-2" 
                            disabled={horometroForm.inicial!==''} 
                            title={horometroForm.inicial === '' ? "Ingrese el valor numérico (acepta punto o coma como decimal)." : "Valor heredado del día anterior."}
                        />
                        {/* Horómetro Final: Usando type="text" */}
                        <input 
                            type="text" 
                            name="final" 
                            placeholder="Horómetro Final (Ej: 10008.0)" 
                            value={horometroForm.final} 
                            onChange={handleModalChange} 
                            className="w-full border p-2" 
                            title="Ingrese el valor numérico (acepta punto o coma como decimal)." 
                        />
                        
                        <div className="flex gap-2 mt-4"><button type="submit" className="flex-1 bg-blue-600 text-white p-2 rounded">Guardar</button><button type="button" onClick={handleCloseModal} className="flex-1 bg-gray-200 p-2 rounded">Cancelar</button></div>
                    </form>
                </div>
            </div>
        )}
        </>
    );
};

const ConsumoView = ({ db, registros, loading, setNotification, setLoading, setErrorMessage }) => {
    const handleDelete = async (id) => { if(!window.confirm("¿Eliminar?")) return; setLoading(true); try { const r = registros.find(reg => reg.id === id); await deleteDoc(doc(db, REGISTRO_COLLECTION_PATH, id)); if (r && r.jornadaId) { await deleteDoc(doc(db, JORNADAS_COLLECTION_PATH, r.jornadaId)); const q = query(collection(db, INVENTARIO_COMBUSTIBLE_LOG_PATH), where("jornadaId", "==", r.jornadaId)); const s = await getDocs(q); s.forEach(async d => await deleteDoc(doc(db, INVENTARIO_COMBUSTIBLE_LOG_PATH, d.id))); } setNotification({ type: 'warning', message: 'Eliminado.' }); } catch (error) { setErrorMessage(error.message); } finally { setLoading(false); } };
    return (
        <section className="bg-white p-6 rounded-xl shadow-lg"><h2 className="text-xl font-semibold mb-4">Historial Consumo</h2><div className="overflow-x-auto"><table className="min-w-full text-sm"><thead><tr><th className="p-2">Fecha</th><th className="p-2">Máquina</th><th className="p-2">Comb.</th><th className="p-2">Reabast.</th><th className="p-2">Real</th><th className="p-2">Eficiencia</th><th className="p-2"></th></tr></thead><tbody>{registros.map(r => { const u = r.vehiculoCombustible==='Gasolina'?'L':'G'; return (<tr key={r.id} className="border-t hover:bg-gray-50"><td className="p-2">{r.fecha}</td><td className="p-2">{r.vehiculoPlaca}</td><td className="p-2"><span className={`px-2 text-xs rounded ${r.vehiculoCombustible==='Gasolina'?'bg-orange-100':'bg-blue-100'}`}>{r.vehiculoCombustible}</span></td><td className="p-2 font-bold">{r.galonesSuministrados} {u}</td><td className="p-2 text-green-700 font-bold">{r.gastoReal.toFixed(2)} {u}</td><td className="p-2 text-purple-700">{formatEficienciaReal(r)}</td><td className="p-2 text-right"><button onClick={()=>handleDelete(r.id)} className="text-red-600">X</button></td></tr>)})}</tbody></table></div></section>
    );
};

// ----------------------------------------------------------------------------------
// REPORTES - DETALLE POR MÁQUINA MEJORADO CON ALERTAS
// ----------------------------------------------------------------------------------
const ReportesSumarios = ({ vehiculos, registros, inventarioLog, loading, errorMessage }) => {
  const [subTab, setSubTab] = useState('global');
  const [fechaInicio, setFechaInicio] = useState('');
  const [fechaFin, setFechaFin] = useState('');
  const [selectedMachine, setSelectedMachine] = useState('');

  const globalData = useMemo(() => {
    const logs = [...inventarioLog].sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
    const stats = {}; let balP = 0, balG = 0;
    if(fechaInicio) logs.forEach(l => { if(l.fecha < fechaInicio) { if(l.combustible==='Gasolina') balG+=l.cantidad; else balP+=l.cantidad; } });
    logs.forEach(l => { const inRange = (!fechaInicio || l.fecha >= fechaInicio) && (!fechaFin || l.fecha <= fechaFin); if(inRange) { if(!stats[l.fecha]) stats[l.fecha] = { fecha: l.fecha, iniP: balP, iniG: balG, cP:0, sP:0, cG:0, sG:0, endP:0, endG:0 }; const d = stats[l.fecha]; if(l.combustible==='Gasolina') { if(l.cantidad>0) d.cG+=l.cantidad; else d.sG+=Math.abs(l.cantidad); balG+=l.cantidad; } else { if(l.cantidad>0) d.cP+=l.cantidad; else d.sP+=Math.abs(l.cantidad); balP+=l.cantidad; } d.endP=balP; d.endG=balG; } else if(!fechaInicio) { if(l.combustible==='Gasolina') balG+=l.cantidad; else balP+=l.cantidad; } });
    return Object.values(stats).sort((a, b) => new Date(a.fecha) - new Date(b.fecha));
  }, [inventarioLog, fechaInicio, fechaFin]);

  const typeData = useMemo(() => {
    const filtered = registros.filter(r => (!fechaInicio || r.fecha >= fechaInicio) && (!fechaFin || r.fecha <= fechaFin));
    const s = { 'Línea Amarilla': {P:0,G:0,H:0}, 'Línea Blanca': {P:0,G:0,H:0}, 'Otros': {P:0,G:0,H:0} };
    filtered.forEach(r => { const v = vehiculos.find(vh=>vh.placa===r.vehiculoPlaca); const k = (v?.tipo==='Línea Amarilla'||v?.tipo==='Línea Blanca') ? v.tipo : 'Otros'; const c = r.vehiculoCombustible || v?.combustible || 'Petroleo'; if(c==='Gasolina') s[k].G += r.gastoReal||0; else s[k].P += r.gastoReal||0; s[k].H += r.horasTrabajadas||0; });
    return Object.entries(s).map(([k, v]) => ({ tipo: k, ...v }));
  }, [registros, vehiculos, fechaInicio, fechaFin]);

  const individualData = useMemo(() => {
    if (!selectedMachine) return [];
    return registros.filter(r => r.vehiculoPlaca === selectedMachine && (!fechaInicio || r.fecha >= fechaInicio) && (!fechaFin || r.fecha <= fechaFin)).sort((a,b)=>new Date(b.fecha)-new Date(a.fecha));
  }, [registros, selectedMachine, fechaInicio, fechaFin]);
  
  const kpiData = useMemo(() => {
    const filtered = registros.filter(r => { if(fechaInicio && r.fecha < fechaInicio) return false; if(fechaFin && r.fecha > fechaFin) return false; return true; });
    return vehiculos.map(v => { const regs = filtered.filter(r => r.vehiculoPlaca === v.placa); const totalHoras = regs.reduce((sum, r) => sum + r.horasTrabajadas, 0); const totalConsumo = regs.reduce((sum, r) => sum + r.gastoReal, 0); return { placa: v.placa, nombre: v.nombre, tipo: v.tipo, combustible: v.combustible, eficiencia: totalHoras>0?totalConsumo/totalHoras:0, totalHoras, totalConsumo }; });
  }, [vehiculos, registros, fechaInicio, fechaFin]);

  if (loading) return <div>Cargando...</div>;
  if (errorMessage) return <div>Error: {errorMessage}</div>;

  return (
    <div className="bg-white p-6 rounded-xl shadow-lg">
      <div className="flex gap-2 mb-4"><input type="date" value={fechaInicio} onChange={e=>setFechaInicio(e.target.value)} className="border p-1" /><input type="date" value={fechaFin} onChange={e=>setFechaFin(e.target.value)} className="border p-1" /><button onClick={()=>{setFechaInicio('');setFechaFin('')}} className="bg-gray-200 px-4 rounded">Limpiar</button></div>
      <div className="flex border-b mb-4"><button onClick={()=>setSubTab('global')} className="px-4 py-2">Global</button><button onClick={()=>setSubTab('tipo')} className="px-4 py-2">Línea</button><button onClick={()=>setSubTab('maquina')} className="px-4 py-2">Máquina</button></div>
      
      {subTab === 'global' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div><h3 className="font-bold text-blue-800">Balance Petróleo (Galones)</h3><table className="w-full text-xs"><thead><tr><th>Fecha</th><th>Saldo Inicial</th><th className="text-green-600">Entrada (Compra)</th><th className="text-red-600">Salida (Consumo)</th><th className="text-blue-600">Saldo Final</th></tr></thead><tbody>
                {globalData.map(d=><tr key={d.fecha} className="border-t">
                    <td>{d.fecha}</td>
                    <td>{(d.iniP ?? 0).toFixed(1)}</td>
                    <td className="text-green-600">{(d.cP ?? 0).toFixed(1)}</td>
                    <td className="text-red-600">{(d.sP ?? 0).toFixed(1)}</td>
                    <td className="font-bold">{(d.endP ?? 0).toFixed(1)}</td>
                </tr>)}
            </tbody></table></div>
            <div><h3 className="font-bold text-orange-800">Balance Gasolina (Litros)</h3><table className="w-full text-xs"><thead><tr><th>Fecha</th><th>Saldo Inicial</th><th className="text-green-600">Entrada (Compra)</th><th className="text-red-600">Salida (Consumo)</th><th className="text-orange-600">Saldo Final</th></tr></thead><tbody>
                {globalData.map(d=><tr key={d.fecha} className="border-t">
                    <td>{d.fecha}</td>
                    <td>{(d.iniG ?? 0).toFixed(1)}</td>
                    <td className="text-green-600">{(d.cG ?? 0).toFixed(1)}</td>
                    <td className="text-red-600">{(d.sG ?? 0).toFixed(1)}</td>
                    <td className="font-bold">{(d.endG ?? 0).toFixed(1)}</td>
                </tr>)}
            </tbody></table></div>
        </div>
      )}
      {subTab === 'tipo' && (
          <div className="grid grid-cols-3 gap-4">
              {typeData.map(t=><div key={t.tipo} className="p-4 border rounded">
                  <h4 className="font-bold">{t.tipo}</h4>
                  <p>H: {(t.H ?? 0).toFixed(1)}</p>
                  <p className="text-blue-600">Pet: {(t.P ?? 0).toFixed(1)} G</p>
                  <p className="text-orange-600">Gas: {(t.G ?? 0).toFixed(1)} L</p>
                  <p className="text-xs mt-2">Prom. G/H: {(((t.H ?? 0) > 0 ? (t.P ?? 0) / t.H : 0)).toFixed(2)} | L/H: {(((t.H ?? 0) > 0 ? (t.G ?? 0) / t.H : 0)).toFixed(2)}</p>
              </div>)}
          </div>
      )}
      
      {/* --- DETALLE POR MÁQUINA (MEJORADO CON ALERTAS VISUALES) --- */}
      {subTab === 'maquina' && (
        <div>
            <select value={selectedMachine} onChange={e=>setSelectedMachine(e.target.value)} className="w-full p-2 border mb-2"><option value="">Selec. Máquina</option>{vehiculos.map(v=><option key={v.placa} value={v.placa}>{v.nombre} ({v.combustible})</option>)}</select>
            {selectedMachine && <div className="overflow-x-auto"><table className="min-w-full text-sm"><thead className="bg-gray-100"><tr><th>Fecha</th><th>Operador</th><th>H.</th><th>Reab.</th><th>Consumo</th><th>S. Final</th><th>Alerta</th></tr></thead><tbody>
                {individualData.map(r => {
                    const u = r.vehiculoCombustible==='Gasolina'?'L':'G';
                    // Lógica de alertas
                    const cap = r.vehiculoCapacidadTanque || 0;
                    const min = r.vehiculoAlertaMinimo || 0;
                    const ini = r.recibidoManana ?? 0;
                    const reab = r.galonesSuministrados ?? 0;
                    const fin = r.dejaTarde ?? 0;
                    
                    const ALERTA_MIN_X3 = (min || 0) * 3; // Nivel de alerta roja

                    const isOver = cap > 0 && (ini + reab) > cap;
                    const isLowRed = min > 0 && fin <= ALERTA_MIN_X3; // Alerta Roja (3X Mínimo)
                    const isLowYellow = min > 0 && fin <= min && !isLowRed; // Alerta Amarilla (Menor a Mínimo)

                    let alertLabel = '';
                    if (isOver) alertLabel += 'Máx ';
                    if (isLowRed) alertLabel += 'Mín (R) ';
                    else if (isLowYellow) alertLabel += 'Mín (A) ';

                    return (
                        <tr key={r.id} className="border-t hover:bg-gray-50">
                            <td className="p-2">{r.fecha}</td>
                            <td className="p-2">{r.operadorNombre}</td>
                            <td className="p-2 font-bold">{(r.horasTrabajadas ?? 0).toFixed(1)}</td>
                            <td className={`p-2 ${isOver ? 'text-orange-600 font-bold' : 'text-blue-600'}`}>
                                {reab>0?`+${reab.toFixed(1)}`:''} {u} {isOver && '⚠️'}
                            </td>
                            <td className="p-2 text-green-700 font-bold">-{(r.gastoReal ?? 0).toFixed(1)} {u}</td>
                            <td className={`p-2 font-bold 
                                ${isLowRed ? 'text-red-600 bg-red-50' : isLowYellow ? 'text-yellow-700 bg-yellow-50' : ''}`}
                            >
                                {fin.toFixed(1)} {u}
                            </td>
                            <td className="p-2 text-xs">
                                {isOver && <span className="bg-orange-100 text-orange-800 px-1 rounded mr-1">Máx</span>}
                                {isLowRed && <span className="bg-red-100 text-red-800 px-1 rounded">ROJA</span>}
                                {isLowYellow && <span className="bg-yellow-100 text-yellow-800 px-1 rounded">AMARILLA</span>}
                            </td>
                        </tr>
                    );
                })}
            </tbody></table></div>}
        </div>
      )}
    </div>
  );
};

// ----------------------------------------------------------------------------------
// APP
// ----------------------------------------------------------------------------------
const App = () => {
  const { userId, isAuthReady, authError } = useAuth();
  const [activeTab, setActiveTab] = useState('inventario');
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');
  const [notification, setNotification] = useState(null);
  const [vehiculos, setVehiculos] = useState([]);
  const [operadores, setOperadores] = useState([]);
  const [registros, setRegistros] = useState([]); 
  const [inventarioLog, setInventarioLog] = useState([]);
  const [saldoPetroleo, setSaldoPetroleo] = useState(0);
  const [saldoGasolina, setSaldoGasolina] = useState(0);

  const closeNotification = () => setNotification(null);

  useEffect(() => { if(!db || !isAuthReady) return; const u1=onSnapshot(query(collection(db, VEHICULOS_COLLECTION_PATH)), s => setVehiculos(s.docs.map(d=>({id:d.id, ...d.data()})))); return u1; }, [db, isAuthReady]);
  useEffect(() => { if(!db || !isAuthReady) return; const u2=onSnapshot(query(collection(db, OPERADORES_COLLECTION_PATH)), s => setOperadores(s.docs.map(d=>({id:d.id, ...d.data()})))); return u2; }, [db, isAuthReady]);
  useEffect(() => { if(!db || !isAuthReady) return; const u3=onSnapshot(query(collection(db, REGISTRO_COLLECTION_PATH), orderBy('fecha','desc')), s => setRegistros(s.docs.map(d=>({id:d.id, ...d.data()})))); return u3; }, [db, isAuthReady]);
  useEffect(() => { 
      if(!db || !isAuthReady) return; 
      setLoading(true);
      const u4=onSnapshot(query(collection(db, INVENTARIO_COMBUSTIBLE_LOG_PATH), orderBy('fecha','desc')), s => {
          const d=s.docs.map(x=>({id:x.id,...x.data()}));
          setInventarioLog(d);
          let p=0,g=0; d.forEach(l=>{if(l.combustible==='Gasolina')g+=l.cantidad;else p+=l.cantidad;});
          setSaldoPetroleo(p); setSaldoGasolina(g); setLoading(false);
      }); 
      return u4; 
  }, [db, isAuthReady]);

  return (
    <div className="min-h-screen bg-gray-100 p-4 font-sans">
      <Notification message={notification?.message} type={notification?.type} onClose={closeNotification} />
      <header className="mb-6"><h1 className="text-3xl font-bold text-gray-800">Gestión de Flota</h1></header>
      <div className="bg-white rounded-xl shadow-2xl overflow-hidden">
        <div className="flex border-b overflow-x-auto">
          <TabButton tabId="inventario" activeTab={activeTab} setActiveTab={setActiveTab}>Inventario</TabButton>
          <TabButton tabId="asignarJornada" activeTab={activeTab} setActiveTab={setActiveTab}>1. Asignar</TabButton>
          <TabButton tabId="registrarHoras" activeTab={activeTab} setActiveTab={setActiveTab}>2. Horas</TabButton>
          <TabButton tabId="consumo" activeTab={activeTab} setActiveTab={setActiveTab}>3. Historial</TabButton>
          <TabButton tabId="reportes" activeTab={activeTab} setActiveTab={setActiveTab}>Reportes</TabButton>
          <TabButton tabId="vehiculos" activeTab={activeTab} setActiveTab={setActiveTab}>Máquinas</TabButton>
          <TabButton tabId="operadores" activeTab={activeTab} setActiveTab={setActiveTab}>Personal</TabButton>
        </div>
        <div className="p-4">
          {activeTab === 'inventario' && <InventarioCombustible db={db} userId={userId} isAuthReady={isAuthReady} loading={loading} setLoading={setLoading} errorMessage={errorMessage} setErrorMessage={setErrorMessage} inventarioLog={inventarioLog} saldoPetroleo={saldoPetroleo} saldoGasolina={saldoGasolina} setNotification={setNotification} />}
          {activeTab === 'vehiculos' && <VehiculoCRUD db={db} userId={userId} isAuthReady={isAuthReady} loading={loading} setLoading={setLoading} errorMessage={errorMessage} setErrorMessage={setErrorMessage} vehiculos={vehiculos} />}
          {activeTab === 'asignarJornada' && <AsignarJornada db={db} userId={userId} isAuthReady={isAuthReady} loading={loading} setLoading={setLoading} errorMessage={errorMessage} setErrorMessage={setErrorMessage} vehiculos={vehiculos} operadores={operadores} setNotification={setNotification} saldoPetroleo={saldoPetroleo} saldoGasolina={saldoGasolina} />}
          {activeTab === 'registrarHoras' && <RegistrarHoras db={db} userId={userId} isAuthReady={isAuthReady} loading={loading} setLoading={setLoading} errorMessage={errorMessage} setErrorMessage={setErrorMessage} vehiculos={vehiculos} registros={registros} setNotification={setNotification} />}
          {activeTab === 'consumo' && <ConsumoView db={db} userId={userId} loading={loading} setLoading={setLoading} errorMessage={errorMessage} setErrorMessage={setErrorMessage} registros={registros} setNotification={setNotification} />}
          {activeTab === 'operadores' && <OperadorCRUD db={db} userId={userId} isAuthReady={isAuthReady} loading={loading} setLoading={setLoading} errorMessage={errorMessage} setErrorMessage={setErrorMessage} operadores={operadores} />}
          {activeTab === 'reportes' && <ReportesSumarios vehiculos={vehiculos} registros={registros} inventarioLog={inventarioLog} loading={loading} errorMessage={errorMessage} />}
        </div>
      </div>
    </div>
  );
};

export default App;