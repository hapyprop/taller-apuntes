/* Taller de Apuntes · versión independiente: guarda todo en este dispositivo */
(function(){
  window.__STANDALONE = true;
  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const KEY = n => "ta:" + n;
  const load = n => { try { return JSON.parse(localStorage.getItem(KEY(n)) || "{}"); } catch (e) { return {}; } };
  const store = (n, o) => localStorage.setItem(KEY(n), JSON.stringify(o));
  const listeners = {};
  const mk = (id, d) => ({ id, exists: !!d, data: () => d ? JSON.parse(JSON.stringify(d)) : undefined });
  function emit(n, changes){
    const all = load(n); const docs = Object.entries(all).map(([id, d]) => mk(id, d));
    (listeners[n] || new Set()).forEach(fn => queueMicrotask(() => fn({ docs, size: docs.length, empty: !docs.length, docChanges: () => changes })));
  }
  function collection(n){
    return {
      path: n,
      doc(id){
        id = id || rid();
        return {
          id,
          async get(){ return mk(id, load(n)[id]); },
          async set(d){ const o = load(n); const ex = id in o; o[id] = JSON.parse(JSON.stringify(d)); store(n, o); emit(n, [{ type: ex ? "modified" : "added", doc: mk(id, o[id]) }]); },
          async update(d){ const o = load(n); o[id] = Object.assign(o[id] || {}, JSON.parse(JSON.stringify(d))); store(n, o); emit(n, [{ type: "modified", doc: mk(id, o[id]) }]); },
          async delete(){ const o = load(n); if (!(id in o)) return; const d = o[id]; delete o[id]; store(n, o); emit(n, [{ type: "removed", doc: mk(id, d) }]); }
        };
      },
      onSnapshot(next){
        (listeners[n] ||= new Set()).add(next);
        queueMicrotask(() => { const docs = Object.entries(load(n)).map(([id, d]) => mk(id, d)); next({ docs, size: docs.length, empty: !docs.length, docChanges: () => docs.map(doc => ({ type: "added", doc })) }); });
        return () => listeners[n].delete(next);
      }
    };
  }
  const db = { collection, doc: path => { const i = path.lastIndexOf("/"); return collection(path.slice(0, i)).doc(path.slice(i + 1)); } };

  /* fotos en IndexedDB */
  const urls = new Map(); let idb = null;
  const openDB = () => new Promise(res => { try { const r = indexedDB.open("taller-fotos", 1); r.onupgradeneeded = () => r.result.createObjectStore("blobs"); r.onsuccess = () => res(r.result); r.onerror = () => res(null); } catch (e) { res(null); } });
  const tx = (mode, fn) => new Promise((res, rej) => { const t = idb.transaction("blobs", mode); const st = t.objectStore("blobs"); const r = fn(st); t.oncomplete = () => res(r && r.result); t.onerror = () => rej(t.error); });
  const ready = (async () => {
    idb = await openDB(); if (!idb) return;
    await new Promise(res => { const t = idb.transaction("blobs"); const c = t.objectStore("blobs").openCursor(); c.onsuccess = () => { const cur = c.result; if (cur) { urls.set(cur.key, URL.createObjectURL(cur.value)); cur.continue(); } else res(); }; c.onerror = () => res(); });
  })();
  window.__assetURL = id => urls.get(id) || "";
  const assets = {
    async upload(blob){ if (!idb) throw { code: "store_unavailable", message: "Este navegador no deja guardar fotos" };
      const id = rid(); try { await tx("readwrite", st => st.put(blob, id)); } catch (e) { throw { code: "quota_exceeded", message: "No queda espacio en el móvil" }; }
      const url = URL.createObjectURL(blob); urls.set(id, url); return { id, url, sizeBytes: blob.size, contentType: blob.type }; },
    async delete(id){ if (!idb) return {}; await tx("readwrite", st => st.delete(id)); const u = urls.get(id); if (u) URL.revokeObjectURL(u); urls.delete(id); return {}; },
    async list(){ return { assets: [...urls.keys()].map(id => ({ id, url: urls.get(id) })), usage: {} }; }
  };
  const downloads = { async save({ filename, data }){ const blob = data instanceof Blob ? data : new Blob([data]);
    try {
      const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
      if (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: filename }); return; }
        catch (e) { if (e && e.name === "AbortError") throw { code: "declined" }; }
      }
    } catch (e) { if (e && e.code === "declined") throw e; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); } };

  window.claude = { use: async name => {
    if (name === "db") { await ready; return db; }
    if (name === "assets") { await ready; return idb ? assets : null; }
    if (name === "downloads") return downloads;
    return null;
  } };
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}

  /* copia de seguridad */
  const COLS = ["notes", "subjects", "photos", "events", "cards", "exams", "practices"];
  document.addEventListener("DOMContentLoaded", () => {
    const $ = id => document.getElementById(id);
    $("bkExport").onclick = () => {
      const out = { app: "taller-apuntes", version: 1, fecha: new Date().toISOString(), datos: {} };
      COLS.forEach(n => out.datos[n] = load(n));
      downloads.save({ filename: "taller-apuntes-copia-" + new Date().toISOString().slice(0, 10) + ".json", data: new Blob([JSON.stringify(out)], { type: "application/json" }) });
    };
    $("bkImport").onclick = () => $("bkFile").click();
    $("bkFile").onchange = async e => {
      const f = e.target.files[0]; e.target.value = ""; if (!f) return;
      try { const j = JSON.parse(await f.text()); if (j.app !== "taller-apuntes" || !j.datos) throw 0;
        COLS.forEach(n => { if (j.datos[n]) store(n, Object.assign(load(n), j.datos[n])); });
        location.reload();
      } catch (err) { alert("Ese archivo no es una copia de Taller de Apuntes."); }
    };
  });
})();
