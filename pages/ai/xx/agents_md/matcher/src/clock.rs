/*
 * Current local time as text. The standard library of rust knows only UTC seconds (no time zones),
 * so localtime_r() of libc is called directly - no dependency (chrono ...) only for that.
 * Works on 64 bit macOS and Linux (layout of "struct tm" is the same there).
 *
 *   clock::now() -> "2025-06-10 12:50:40"
 *
 * Used for "created" of a new snippet (crud.rs) and for lines of the log (main.rs log()).
 */

use std::os::raw::{c_char, c_int, c_long};

// struct tm of libc (glibc and macOS: 9 ints, then gmtoff and zone)
#[repr(C)]
struct Tm {
    tm_sec: c_int,
    tm_min: c_int,
    tm_hour: c_int,
    tm_mday: c_int,
    tm_mon: c_int,
    tm_year: c_int,
    tm_wday: c_int,
    tm_yday: c_int,
    tm_isdst: c_int,
    tm_gmtoff: c_long,
    tm_zone: *const c_char,
}

extern "C" {
    fn time(t: *mut c_long) -> c_long;
    fn localtime_r(t: *const c_long, tm: *mut Tm) -> *mut Tm;
}

pub fn now() -> String {
    // zeroed struct is a valid "struct tm", localtime_r fills it (on failure it stays zeroed: 1900-01-00 00:00:00)
    let tm = unsafe {
        let seconds = time(std::ptr::null_mut());

        let mut tm: Tm = std::mem::zeroed();

        localtime_r(&seconds, &mut tm);

        tm
    };

    format!(
        "{:04}-{:02}-{:02} {:02}:{:02}:{:02}",
        tm.tm_year + 1900,
        tm.tm_mon + 1,
        tm.tm_mday,
        tm.tm_hour,
        tm.tm_min,
        tm.tm_sec
    )
}
