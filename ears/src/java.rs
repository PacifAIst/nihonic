// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

//! For Speech.java. A mistake in here must not take the app with it, so every call catches what goes wrong.

use crate::{Detector, Speech};
use jni_sys::{jboolean, jbyteArray, jclass, jfloatArray, jint, jlong, jsize, jstring, JNIEnv};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::Mutex;

struct All {
    speech: Speech,
    /// Asked by the thread of the microphone, while another one writes.
    ear: Mutex<Detector>,
}

fn safe<T>(other: T, f: impl FnOnce() -> T) -> T {
    catch_unwind(AssertUnwindSafe(f)).unwrap_or(other)
}
/// # Safety: `at` came from open() and not yet from close(); Speech.java sees to that.
unsafe fn all<'a>(at: jlong) -> &'a All {
    unsafe { &*(at as *const All) }
}
/// # Safety: called by Java with its own env and array.
unsafe fn floats(env: *mut JNIEnv, a: jfloatArray) -> Vec<f32> {
    unsafe {
        let n = (**env).GetArrayLength.unwrap()(env, a).max(0);
        let mut v = vec![0f32; n as usize];
        (**env).GetFloatArrayRegion.unwrap()(env, a, 0, n, v.as_mut_ptr());
        v
    }
}

/// # Safety: called by Java.
#[no_mangle]
pub unsafe extern "system" fn Java_io_github_pacifaist_nihonic_voice_Speech_open(env: *mut JNIEnv, _: jclass, folder: jbyteArray, threads: jint) -> jlong {
    safe(0, || {
        let path = unsafe {
            let n = (**env).GetArrayLength.unwrap()(env, folder).max(0);
            let mut b = vec![0u8; n as usize];
            (**env).GetByteArrayRegion.unwrap()(env, folder, 0, n, b.as_mut_ptr().cast());
            std::path::PathBuf::from(String::from_utf8_lossy(&b).into_owned())
        };
        let (Ok(ja), Ok(vad)) = (std::fs::read(path.join("ja.tzf")), std::fs::read(path.join("vad.onnx"))) else { return 0 };
        match Speech::new(&ja, &vad, threads.max(1) as usize) {
            Ok(speech) => Box::into_raw(Box::new(All { speech, ear: Mutex::default() })) as jlong,
            Err(_) => 0,
        }
    })
}

/// # Safety: called by Java, once.
#[no_mangle]
pub unsafe extern "system" fn Java_io_github_pacifaist_nihonic_voice_Speech_close(_: *mut JNIEnv, _: jclass, at: jlong) {
    drop(unsafe { Box::from_raw(at as *mut All) });
}

/// # Safety: called by Java.
#[no_mangle]
pub unsafe extern "system" fn Java_io_github_pacifaist_nihonic_voice_Speech_write(env: *mut JNIEnv, _: jclass, at: jlong, pcm: jfloatArray) -> jstring {
    let text = safe(None, || unsafe { Some(all(at).speech.write(&floats(env, pcm))) });
    let Some(text) = text else { return std::ptr::null_mut() };
    let t: Vec<u16> = text.encode_utf16().collect();
    unsafe { (**env).NewString.unwrap()(env, t.as_ptr(), t.len() as jsize) }
}

/// # Safety: called by Java.
#[no_mangle]
pub unsafe extern "system" fn Java_io_github_pacifaist_nihonic_voice_Speech_speechIn(env: *mut JNIEnv, _: jclass, at: jlong, pcm: jfloatArray) -> jboolean {
    safe(1, || unsafe { all(at).speech.speech_in(&floats(env, pcm)) as jboolean })
}

/// One frame of 512. Bit 1: hears speech. Bit 2: a sentence just ended.
/// # Safety: called by Java.
#[no_mangle]
pub unsafe extern "system" fn Java_io_github_pacifaist_nihonic_voice_Speech_accept(env: *mut JNIEnv, _: jclass, at: jlong, frame: jfloatArray) -> jint {
    safe(0, || {
        let (a, f) = unsafe { (all(at), floats(env, frame)) };
        if f.len() != crate::FRAME {
            return 0;
        }
        let mut ear = a.ear.lock().unwrap_or_else(|e| e.into_inner());
        let ended = ear.feed(a.speech.vad(), &f);
        ear.speech as jint | (ended as jint) << 1
    })
}

/// # Safety: called by Java.
#[no_mangle]
pub unsafe extern "system" fn Java_io_github_pacifaist_nihonic_voice_Speech_reset(_: *mut JNIEnv, _: jclass, at: jlong) {
    safe((), || *unsafe { all(at) }.ear.lock().unwrap_or_else(|e| e.into_inner()) = Detector::default());
}
