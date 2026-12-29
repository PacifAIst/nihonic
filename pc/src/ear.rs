// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

//! Hears and speaks. The same models and numbers as in the Android app, where Loudness.java, Ear.java and Speech.java give the
//! reasons for them.

use sherpa_onnx::*;
use std::path::Path;

pub const RATE: usize = 16000;
const FRAME: usize = 512;
/// So long without a voice ends a sentence. In almost perfect silence, the detector sometimes never lets go.
const QUIET: usize = RATE * 3 / 2;
/// In a room with music or a television, a sentence would never end by itself.
const LONGEST: usize = RATE * 20;
/// Below this there are only the last bits of the converter.
const NOTHING: f32 = 0.0007;
const TARGET: f32 = 0.35;

fn file(dir: &Path, name: &str) -> Option<String> {
    Some(dir.join(name).to_string_lossy().into_owned())
}
fn peak(pcm: &[f32]) -> f32 {
    pcm.iter().fold(0.0, |a, v| a.max(v.abs()))
}

/// Makes a quiet voice loud enough. A voice is not what is louder than a fixed value, but what is clearly louder than the room.
struct Loudness {
    top: f32,
    times: f32,
    low: f32,
    low_before: f32,
    n: usize,
    voice: bool,
}

impl Loudness {
    fn new() -> Self {
        Loudness { top: 0.001, times: 1.0, low: 1.0, low_before: 1.0, n: 0, voice: false }
    }
    fn up(&mut self, frame: &[f32]) -> Vec<f32> {
        let peak = peak(frame);
        self.low = self.low.min(peak);
        let room = self.low.min(self.low_before).max(0.0001);
        self.n += 1;
        if self.n >= 48 {
            self.n = 0;
            self.low_before = self.low;
            self.low = 1.0;
        }
        self.voice = peak > NOTHING && peak > room * 3.0;
        self.top = peak.max(self.top * 0.96);
        // A quiet room must stay quiet, or the detector takes its hiss for speech.
        let want = (TARGET / self.top).min(100.0).min(0.03 / room).max(1.0);
        let from = self.times;
        self.times = want;
        frame.iter().enumerate().map(|(i, v)| (v * (from + (want - from) * (i as f32 / 64.0).min(1.0))).clamp(-1.0, 1.0)).collect()
    }
}

/// A whole recording at once, so that nothing pumps up and down in it.
fn whole(pcm: &[f32]) -> Vec<f32> {
    let peak = peak(pcm);
    let t = if (NOTHING..TARGET).contains(&peak) { (TARGET / peak).min(100.0) } else { 1.0 };
    pcm.iter().map(|v| v * t).collect()
}

fn detector(models: &Path) -> Option<VoiceActivityDetector> {
    let silero_vad = SileroVadModelConfig {
        model: file(models, "vad.onnx"),
        threshold: 0.5,
        min_silence_duration: 0.7,
        min_speech_duration: 0.25,
        window_size: FRAME as i32,
        max_speech_duration: 20.0,
    };
    VoiceActivityDetector::create(&VadModelConfig { silero_vad, sample_rate: RATE as i32, num_threads: 1, ..Default::default() }, 30.0)
}

/// Hands-free: cuts what the microphone hears into sentences.
pub struct Ear {
    vad: VoiceActivityDetector,
    loudness: Loudness,
    /// What did not fill a frame yet.
    rest: Vec<f32>,
    /// The last second. The detector needs a moment to be sure that this is speech.
    before: Vec<f32>,
    take: Vec<f32>,
    pub hearing: bool,
    quiet: usize,
}

impl Ear {
    pub fn new(models: &Path) -> Option<Self> {
        Some(Ear { vad: detector(models)?, loudness: Loudness::new(), rest: vec![], before: vec![], take: vec![], hearing: false, quiet: QUIET })
    }
    pub fn reset(&mut self) {
        self.vad.reset();
        self.vad.clear();
        self.loudness = Loudness::new();
        self.rest.clear();
        self.before.clear();
        self.take.clear();
        self.hearing = false;
        self.quiet = QUIET;
    }
    /// Gives the sentence when it is over.
    pub fn feed(&mut self, pcm: &[f32]) -> Option<Vec<f32>> {
        self.rest.extend_from_slice(pcm);
        while self.rest.len() >= FRAME {
            let frame: Vec<f32> = self.rest.drain(..FRAME).collect();
            self.vad.accept_waveform(&self.loudness.up(&frame));
            self.quiet = if self.loudness.voice { 0 } else { (self.quiet + FRAME).min(QUIET) };
            if !self.hearing && self.quiet < QUIET && self.vad.detected() {
                self.hearing = true;
                self.take = std::mem::take(&mut self.before);
            }
            let into = if self.hearing { &mut self.take } else { &mut self.before };
            into.extend_from_slice(&frame);
            if self.before.len() > RATE {
                self.before.drain(..FRAME);
            }
            // Asked every time, because a very short sound can end before it counts as speech.
            let ended = !self.vad.is_empty();
            while !self.vad.is_empty() {
                self.vad.pop();
            }
            if self.hearing && (ended || self.quiet >= QUIET || self.take.len() >= LONGEST) {
                let done = std::mem::take(&mut self.take);
                self.reset();
                return Some(done);
            }
        }
        None
    }
}

pub struct Speech {
    recognizer: OfflineRecognizer,
    voice: OfflineTts,
}

impl Speech {
    pub fn new(models: &Path) -> Option<Self> {
        let threads = std::thread::available_parallelism().map_or(2, |n| n.get().clamp(1, 4)) as i32;
        let ears = models.join("ears");
        let mut c = OfflineRecognizerConfig::default();
        c.model_config.transducer = OfflineTransducerModelConfig { encoder: file(&ears, "encoder.onnx"), decoder: file(&ears, "decoder.onnx"), joiner: file(&ears, "joiner.onnx") };
        c.model_config.tokens = file(&ears, "tokens.txt");
        c.model_config.model_type = Some("transducer".into());
        c.model_config.num_threads = threads;
        // Without it, a sentence with a pause often lost one of its halves.
        c.blank_penalty = 3.0;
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
        v.model.num_threads = threads;
        Some(Speech { recognizer: OfflineRecognizer::create(&c)?, voice: OfflineTts::create(&v)? })
    }

    /// Sound in, Japanese out.
    pub fn write(&self, pcm: &[f32]) -> String {
        let pcm = whole(pcm);
        let text = self.decode(&pcm);
        // Few words for so much sound: after a pause, the model sometimes drops the rest. The halves come out well.
        let seconds = pcm.len() as f32 / RATE as f32 - 1.7;
        if seconds > 1.0 && (text.chars().count() as f32) < seconds * 5.0 {
            if let Some(cut) = pause(&pcm) {
                let halves = self.decode(&pcm[..cut]) + &self.decode(&pcm[cut..]);
                if halves.chars().count() > text.chars().count() {
                    return halves;
                }
            }
        }
        text
    }

    fn decode(&self, pcm: &[f32]) -> String {
        // The last word gets lost if the sound stops right behind it.
        let mut padded = pcm.to_vec();
        padded.resize(pcm.len() + RATE * 2 / 5, 0.0);
        let s = self.recognizer.create_stream();
        s.accept_waveform(RATE as i32, &padded);
        self.recognizer.decode(&s);
        tidy(&s.get_result().map(|r| r.text).unwrap_or_default())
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

/// Whether anybody speaks in a recording that a button started and stopped. Given pure noise, the models make up a word.
pub fn speech_in(models: &Path, pcm: &[f32]) -> bool {
    let Some(vad) = detector(models) else { return true };
    whole(pcm).chunks_exact(FRAME).any(|f| {
        vad.accept_waveform(f);
        vad.detected() || !vad.is_empty()
    })
}

/// The middle of the longest pause inside the sentence, if there is one of a fifth of a second.
fn pause(pcm: &[f32]) -> Option<usize> {
    let step = RATE / 50;
    let loud: Vec<f32> = pcm.chunks_exact(step).map(|c| (c.iter().map(|v| v * v).sum::<f32>() / step as f32).sqrt()).collect();
    let floor = loud.iter().fold(0f32, |a, v| a.max(*v)) / 10.0;
    let first = loud.iter().position(|v| *v >= floor)?;
    let last = loud.iter().rposition(|v| *v >= floor)?;
    let (mut best, mut at, mut run) = (0, 0, 0);
    for i in first..=last {
        run = if loud[i] < floor { run + 1 } else { 0 };
        if run > best {
            best = run;
            at = i - run / 2;
        }
    }
    (best >= 10).then_some(at * step)
}

/// Japanese has no spaces between words, but the models put some in.
fn tidy(text: &str) -> String {
    let t: Vec<char> = text.trim().chars().collect();
    let wide = |i: usize| t.get(i).is_some_and(|c| *c > '\u{7f}');
    (0..t.len()).filter(|&i| !(t[i] == ' ' || t[i] == '\u{3000}') || !(wide(i - 1) || wide(i + 1))).map(|i| t[i]).collect()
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
