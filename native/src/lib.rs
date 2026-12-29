//! صدانویس — JNI bridge to tinyasr (GPL-3.0-or-later). Raw JNI (no dependencies).
//! Strings cross the boundary as UTF-8 byte[] in both directions.
#![allow(non_snake_case, clippy::missing_safety_doc)]
pub use tinyasr;
use std::ffi::{c_char, c_void, CStr, CString};
use std::sync::Mutex;

type JEnv = *mut *const *const c_void; // JNIEnv*
type JObj = *mut c_void;
type JLong = i64;
type JInt = i32;

unsafe fn fnp(env: JEnv, idx: usize) -> *const c_void { *(*env).add(idx) }
unsafe fn arr_len(env: JEnv, a: JObj) -> JInt {
    let f: extern "system" fn(JEnv, JObj) -> JInt = std::mem::transmute(fnp(env, 171));
    f(env, a)
}
unsafe fn get_bytes(env: JEnv, a: JObj) -> Vec<u8> {
    if a.is_null() { return Vec::new(); }
    let n = arr_len(env, a).max(0) as usize;
    let mut v = vec![0u8; n];
    let f: extern "system" fn(JEnv, JObj, JInt, JInt, *mut u8) = std::mem::transmute(fnp(env, 200));
    f(env, a, 0, n as JInt, v.as_mut_ptr());
    v
}
unsafe fn new_bytes(env: JEnv, s: &[u8]) -> JObj {
    let nb: extern "system" fn(JEnv, JInt) -> JObj = std::mem::transmute(fnp(env, 176));
    let a = nb(env, s.len() as JInt);
    if a.is_null() { return a; }
    let set: extern "system" fn(JEnv, JObj, JInt, JInt, *const u8) = std::mem::transmute(fnp(env, 208));
    set(env, a, 0, s.len() as JInt, s.as_ptr());
    a
}
unsafe fn get_floats(env: JEnv, a: JObj, n: usize) -> Vec<f32> {
    let mut v = vec![0f32; n];
    let f: extern "system" fn(JEnv, JObj, JInt, JInt, *mut f32) = std::mem::transmute(fnp(env, 205));
    f(env, a, 0, n as JInt, v.as_mut_ptr());
    v
}
unsafe fn cbytes(env: JEnv, a: JObj) -> CString {
    let mut v = get_bytes(env, a);
    v.retain(|&b| b != 0);
    CString::new(v).unwrap_or_default()
}

extern "C" {
    fn tinyasr_load_file(asr: *const c_char, vad: *const c_char, err: *mut c_char, n: usize) -> *mut c_void;
    fn tinyasr_set_para_file(m: *mut c_void, p: *const c_char, err: *mut c_char, n: usize) -> i32;
    fn tinyasr_set_threads(m: *mut c_void, t: u32);
    fn tinyasr_free(m: *mut c_void);
    fn tinyasr_file_new(m: *const c_void, lang: *const c_char, beam: u32, err: *mut c_char, n: usize) -> *mut c_void;
    fn tinyasr_file_push(f: *mut c_void, pcm: *const f32, n: usize);
    fn tinyasr_file_finish(f: *mut c_void);
    fn tinyasr_file_next(f: *mut c_void) -> *const c_char;
    fn tinyasr_file_position(f: *const c_void) -> f32;
    fn tinyasr_file_free(f: *mut c_void);
    fn sched_setaffinity(pid: i32, size: usize, mask: *const c_void) -> i32;
}

static LAST_ERR: Mutex<String> = Mutex::new(String::new());
fn set_err(e: &[u8]) {
    let end = e.iter().position(|&b| b == 0).unwrap_or(e.len());
    *LAST_ERR.lock().unwrap() = String::from_utf8_lossy(&e[..end]).into_owned();
}
/// Drains ready pieces and merges their JSON arrays into one array.
unsafe fn drain(f: *mut c_void) -> String {
    let mut parts: Vec<String> = Vec::new();
    loop {
        let p = tinyasr_file_next(f);
        if p.is_null() { break; }
        let s = CStr::from_ptr(p).to_string_lossy();
        let t = s.trim();
        let inner = t.strip_prefix('[').and_then(|x| x.strip_suffix(']')).unwrap_or("").trim();
        if !inner.is_empty() { parts.push(inner.to_string()); }
    }
    format!("[{}]", parts.join(","))
}

#[no_mangle]
pub unsafe extern "system" fn Java_ir_sadanevis_app_Asr_lastError(env: JEnv, _c: JObj) -> JObj {
    let e = LAST_ERR.lock().unwrap().clone();
    new_bytes(env, e.as_bytes())
}

#[no_mangle]
pub unsafe extern "system" fn Java_ir_sadanevis_app_Asr_load(env: JEnv, _c: JObj, asr: JObj, vad: JObj, par: JObj) -> JLong {
    let (a, v, p) = (cbytes(env, asr), cbytes(env, vad), cbytes(env, par));
    let mut err = [0u8; 512];
    let m = tinyasr_load_file(a.as_ptr(), v.as_ptr(), err.as_mut_ptr() as *mut c_char, err.len());
    if m.is_null() { set_err(&err); return 0; }
    if !p.as_bytes().is_empty() {
        let _ = tinyasr_set_para_file(m, p.as_ptr(), err.as_mut_ptr() as *mut c_char, err.len());
    }
    m as JLong
}

/// Pins the calling thread to the big cores (tinyasr.h recipe); returns how many (0: unknown, nothing pinned).
#[no_mangle]
pub unsafe extern "system" fn Java_ir_sadanevis_app_Asr_pinBigCores(_env: JEnv, _c: JObj) -> JInt {
    let mut caps = Vec::new();
    for i in 0..1024 {
        match std::fs::read_to_string(format!("/sys/devices/system/cpu/cpu{i}/cpu_capacity")) {
            Ok(s) => caps.push(s.trim().parse::<i64>().unwrap_or(0)),
            Err(_) => break,
        }
    }
    let max = caps.iter().copied().max().unwrap_or(0);
    if max <= 0 { return 0; }
    let mut set = [0u64; 16]; // cpu_set_t: 1024 bits
    let mut big = 0;
    for (i, &c) in caps.iter().enumerate() {
        if c * 10 >= max * 9 { set[i / 64] |= 1u64 << (i % 64); big += 1; }
    }
    if sched_setaffinity(0, std::mem::size_of_val(&set), set.as_ptr() as *const c_void) != 0 { return 0; }
    big
}

#[no_mangle]
pub unsafe extern "system" fn Java_ir_sadanevis_app_Asr_setThreads(_env: JEnv, _c: JObj, m: JLong, n: JInt) {
    tinyasr_set_threads(m as *mut c_void, n.max(1) as u32)
}

#[no_mangle]
pub unsafe extern "system" fn Java_ir_sadanevis_app_Asr_free(_env: JEnv, _c: JObj, m: JLong) {
    if m != 0 { tinyasr_free(m as *mut c_void) }
}

#[no_mangle]
pub unsafe extern "system" fn Java_ir_sadanevis_app_Asr_fileNew(env: JEnv, _c: JObj, m: JLong, lang: JObj, beam: JInt) -> JLong {
    let l = cbytes(env, lang);
    let mut err = [0u8; 512];
    let f = tinyasr_file_new(m as *const c_void, l.as_ptr(), beam.max(0) as u32, err.as_mut_ptr() as *mut c_char, err.len());
    if f.is_null() { set_err(&err); }
    f as JLong
}

#[no_mangle]
pub unsafe extern "system" fn Java_ir_sadanevis_app_Asr_push(env: JEnv, _c: JObj, f: JLong, pcm: JObj, n: JInt) -> JObj {
    let n = n.max(0) as usize;
    let buf = get_floats(env, pcm, n);
    tinyasr_file_push(f as *mut c_void, buf.as_ptr(), n);
    let out = drain(f as *mut c_void);
    new_bytes(env, out.as_bytes())
}

#[no_mangle]
pub unsafe extern "system" fn Java_ir_sadanevis_app_Asr_finish(env: JEnv, _c: JObj, f: JLong) -> JObj {
    tinyasr_file_finish(f as *mut c_void);
    let out = drain(f as *mut c_void);
    new_bytes(env, out.as_bytes())
}

#[no_mangle]
pub unsafe extern "system" fn Java_ir_sadanevis_app_Asr_position(_env: JEnv, _c: JObj, f: JLong) -> f32 {
    tinyasr_file_position(f as *const c_void)
}

#[no_mangle]
pub unsafe extern "system" fn Java_ir_sadanevis_app_Asr_fileFree(_env: JEnv, _c: JObj, f: JLong) {
    if f != 0 { tinyasr_file_free(f as *mut c_void) }
}
