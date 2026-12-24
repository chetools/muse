//! WASM ABI: the page writes a UTF-8 JSON request into the input buffer
//! and reads the UTF-8 JSON response from the output buffer, through
//! exported buffer pointers and one dispatch function returning a status
//! code (0 on success, negative on overflow or invalid UTF-8). The same
//! exports exist natively; the global simulator sits behind a
//! `OnceLock<Mutex<..>>`.

use crate::sim::Sim;
use std::cell::UnsafeCell;
use std::sync::{Mutex, OnceLock};

/// Input buffer capacity, bytes.
pub const IN_CAP: usize = 64 * 1024;
/// Output buffer capacity, bytes.
pub const OUT_CAP: usize = 256 * 1024;

struct StaticBuf<const N: usize>(UnsafeCell<[u8; N]>);

// The buffers are only touched through the dispatch entry points below,
// which the single-threaded WASM page (and native tests, serially) call.
unsafe impl<const N: usize> Sync for StaticBuf<N> {}

static IN_BUF: StaticBuf<IN_CAP> = StaticBuf(UnsafeCell::new([0u8; IN_CAP]));
static OUT_BUF: StaticBuf<OUT_CAP> = StaticBuf(UnsafeCell::new([0u8; OUT_CAP]));
static OUT_LEN: Mutex<usize> = Mutex::new(0);

fn global_sim() -> &'static Mutex<Sim> {
    static SIM: OnceLock<Mutex<Sim>> = OnceLock::new();
    SIM.get_or_init(|| Mutex::new(Sim::new()))
}

/// Dispatch one JSON command against the global simulator.
pub fn dispatch_json(request: &str) -> String {
    let mutex = global_sim();
    let mut sim = match mutex.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    sim.dispatch(request)
}

/// Pointer to the input buffer.
#[no_mangle]
pub extern "C" fn eo_in_buf_ptr() -> *mut u8 {
    IN_BUF.0.get().cast::<u8>()
}

/// Input buffer capacity in bytes.
#[no_mangle]
pub extern "C" fn eo_in_buf_cap() -> usize {
    IN_CAP
}

/// Pointer to the output buffer.
#[no_mangle]
pub extern "C" fn eo_out_buf_ptr() -> *const u8 {
    OUT_BUF.0.get().cast::<u8>()
}

/// Length of the last response in the output buffer, bytes.
#[no_mangle]
pub extern "C" fn eo_out_buf_len() -> usize {
    match OUT_LEN.lock() {
        Ok(guard) => *guard,
        Err(poisoned) => *poisoned.into_inner(),
    }
}

/// Dispatch the `in_len` bytes in the input buffer as a JSON command and
/// write the JSON response to the output buffer. Returns 0 on success,
/// -1 when `in_len` exceeds the input capacity, -2 on invalid UTF-8,
/// and -3 when the response exceeds the output capacity.
#[no_mangle]
pub extern "C" fn eo_dispatch(in_len: usize) -> i32 {
    if in_len > IN_CAP {
        return -1;
    }
    // SAFETY: in_len <= IN_CAP checked above; the caller wrote the
    // request bytes into the input buffer before calling.
    let request_bytes: &[u8] =
        unsafe { std::slice::from_raw_parts(IN_BUF.0.get().cast::<u8>(), in_len) };
    let request = match std::str::from_utf8(request_bytes) {
        Ok(text) => text.to_string(),
        Err(_) => return -2,
    };
    let response = dispatch_json(&request);
    let response_bytes = response.as_bytes();
    if response_bytes.len() > OUT_CAP {
        return -3;
    }
    // SAFETY: response length <= OUT_CAP checked above.
    let out_slice: &mut [u8] =
        unsafe { std::slice::from_raw_parts_mut(OUT_BUF.0.get().cast::<u8>(), OUT_CAP) };
    for (dst, src) in out_slice.iter_mut().zip(response_bytes.iter()) {
        *dst = *src;
    }
    match OUT_LEN.lock() {
        Ok(mut guard) => *guard = response_bytes.len(),
        Err(poisoned) => *poisoned.into_inner() = response_bytes.len(),
    }
    0
}
