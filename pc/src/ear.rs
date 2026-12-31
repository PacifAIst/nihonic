// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

//! Hears with TinyASR (ears/src/lib.rs, the same code as in the Android app and on the website) and speaks with Supertonic.

use sherpa_onnx::{GenerationConfig, OfflineTts, OfflineTtsConfig, OfflineTtsSupertonicModelConfig};
use std::path::Path;

fn file(dir: &Path, name: &str) -> Option<String> {
    Some(dir.join(name).to_string_lossy().into_owned())
}

pub struct Speech {
    pub ears: ears::Speech,
    voice: OfflineTts,
}

impl Speech {
    pub fn new(models: &Path) -> Option<Self> {
        let threads = std::thread::available_parallelism().map_or(2, |n| n.get().clamp(1, 4));
        let mouth = models.join("voice");
        let mut v = OfflineTtsConfig::default();
        v.model.supertonic = OfflineTtsSupertonicModelConfig {
            duration_predictor: file(&mouth, "duration_predictor.int8.onnx"),
            text_encoder: file(&mouth, "text_encoder.int8.onnx"),
            vector_estimator: file(&mouth, "vector_estimator.int8.onnx"),
            vocoder: file(&mouth, "vocoder.int8.onnx"),
            tts_json: file(&mouth, "tts.json"),
            unicode_indexer: file(&mouth, "unicode_indexer.bin"),
            voice_style: file(&mouth, "voice.bin"),
        };
        v.model.num_threads = threads as i32;
        let ears = ears::Speech::new(&std::fs::read(models.join("ja.tzf")).ok()?, &std::fs::read(models.join("vad.onnx")).ok()?, threads).ok()?;
        Some(Speech { ears, voice: OfflineTts::create(&v)? })
    }

    /// Japanese in, a WAV file out.
    pub fn say(&self, text: &str, voice: i32, rate: f32) -> Option<Vec<u8>> {
        let text: String = text.chars().filter(|c| !c.is_control()).take(600).collect();
        let g = GenerationConfig {
            sid: voice.clamp(0, self.voices() - 1),
            speed: rate.clamp(0.5, 2.0),
            num_steps: 6,
            silence_scale: 0.2,
            extra: Some([("lang".to_string(), "ja".into())].into_iter().collect()),
            ..Default::default()
        };
        let sound = self.voice.generate_with_config(&text, &g, None::<fn(&[f32], f32) -> bool>)?;
        Some(wav(sound.samples(), sound.sample_rate() as u32))
    }
    pub fn voices(&self) -> i32 {
        self.voice.num_speakers()
    }
}

fn wav(samples: &[f32], rate: u32) -> Vec<u8> {
    let n = samples.len() as u32 * 2;
    let mut out = Vec::with_capacity(44 + n as usize);
    out.extend(b"RIFF");
    out.extend((36 + n).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend([1, 0, 1, 0]);
    out.extend(rate.to_le_bytes());
    out.extend((rate * 2).to_le_bytes());
    out.extend([2, 0, 16, 0]);
    out.extend(b"data");
    out.extend(n.to_le_bytes());
    for v in samples {
        out.extend(((v.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
    }
    out
}
