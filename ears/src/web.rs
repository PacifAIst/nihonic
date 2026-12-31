// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

//! For web/src/tiny.js, which runs in a worker of its own. One recognizer, one thread.

use crate::{Ear, Speech};
use std::cell::RefCell;

#[derive(Default)]
struct All {
    speech: Option<Speech>,
    ear: Ear,
    text: String,
}
thread_local!(static ALL: RefCell<All> = RefCell::default());

/// Room for n bytes that JavaScript fills. The function that gets them also frees them.
#[no_mangle]
pub extern "C" fn room(n: usize) -> *mut f32 {
    Box::into_raw(vec![0f32; n.div_ceil(4)].into_boxed_slice()).cast()
}
/// # Safety: p came from room(n).
unsafe fn take(p: *mut f32, n: usize) -> Box<[f32]> {
    unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(p, n.div_ceil(4))) }
}
/// # Safety: p came from room(n).
unsafe fn bytes<'a>(p: *const f32, n: usize) -> &'a [u8] {
    unsafe { std::slice::from_raw_parts(p.cast(), n) }
}

/// # Safety: both came from room().
#[no_mangle]
pub unsafe extern "C" fn load(ja: *mut f32, ja_n: usize, vad: *mut f32, vad_n: usize) -> bool {
    let s = Speech::new(unsafe { bytes(ja, ja_n) }, unsafe { bytes(vad, vad_n) }, 1).ok();
    unsafe { (take(ja, ja_n), take(vad, vad_n)) };
    ALL.with_borrow_mut(|a| {
        a.speech = s;
        a.speech.is_some()
    })
}

#[no_mangle]
pub extern "C" fn fresh() {
    ALL.with_borrow_mut(|a| a.ear = Ear::default());
}

/// Hands-free. 0: nobody speaks. 1: somebody does. 2: a sentence is over, its text is ready.
/// # Safety: p came from room(n).
#[no_mangle]
pub unsafe extern "C" fn listen(p: *mut f32, n: usize) -> u32 {
    let pcm = unsafe { take(p, n) };
    ALL.with_borrow_mut(|a| {
        let Some(s) = &a.speech else { return 0 };
        if let Some(sentence) = a.ear.feed(s.vad(), &pcm) {
            a.text = s.write(&sentence);
            return 2;
        }
        a.ear.hearing as u32
    })
}

/// A whole recording. The text is empty if nobody spoke.
/// # Safety: p came from room(n).
#[no_mangle]
pub unsafe extern "C" fn hear(p: *mut f32, n: usize) {
    let pcm = unsafe { take(p, n) };
    ALL.with_borrow_mut(|a| a.text = a.speech.as_ref().filter(|s| s.speech_in(&pcm)).map(|s| s.write(&pcm)).unwrap_or_default());
}

#[no_mangle]
pub extern "C" fn text() -> *const u8 {
    ALL.with_borrow(|a| a.text.as_ptr())
}
#[no_mangle]
pub extern "C" fn text_length() -> usize {
    ALL.with_borrow(|a| a.text.len())
}
