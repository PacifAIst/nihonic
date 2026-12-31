// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

//! Hears Japanese on the device, for the Android app, the offline package and the website. TinyASR writes it down, Silero VAD tells
//! speech from silence. On Android, Loudness and Ear exist a second time in Java, where the microphone is; the reasons are there.

#[cfg(feature = "java")]
mod java;
#[cfg(target_arch = "wasm32")]
mod web;

use tinyasr::{Files, Models, Transcription, Vad, VadState, DEFAULT_BEAM};

pub const RATE: usize = 16000;
pub const FRAME: usize = 512;
/// So long without a voice ends a sentence. In almost perfect silence, the detector sometimes never lets go.
const QUIET: usize = RATE * 3 / 2;
/// In a room with music or a television, a sentence would never end by itself.
const LONGEST: usize = RATE * 20;
/// Below this there are only the last bits of the converter.
const NOTHING: f32 = 0.0007;
const TARGET: f32 = 0.35;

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

/// Where speech begins and ends in a stream of frames.
pub struct Detector {
    state: VadState,
    /// Samples so far, and where the present stretch of speech or silence began.
    now: usize,
    began: usize,
    quiet: usize,
    pub speech: bool,
}

impl Default for Detector {
    fn default() -> Self {
        Detector { state: VadState::new(), now: 0, began: 0, quiet: 0, speech: false }
    }
}

impl Detector {
    /// True once, when a sentence is over: 0.7 seconds after its last sound.
    pub fn feed(&mut self, vad: &Vad, frame: &[f32]) -> bool {
        let p = vad.chunk(&mut self.state, frame);
        self.now += FRAME;
        if p > 0.5 {
            self.quiet = 0;
            if self.began == 0 {
                self.began = self.now;
            }
            // A quarter of a second, or a cough would be a sentence.
            self.speech |= self.now - self.began >= RATE / 4;
            return false;
        }
        if !self.speech {
            self.began = 0;
            return false;
        }
        // Between the two values, it is not sure, and speech goes on.
        if p > 0.35 {
            return false;
        }
        if self.quiet == 0 {
            self.quiet = self.now;
        }
        if self.now - self.quiet < RATE * 7 / 10 {
            return false;
        }
        (self.began, self.quiet, self.speech) = (0, 0, false);
        true
    }
}

/// The two models: one finds speech, the other writes it down.
pub struct Speech {
    models: Models,
    vad: Vad,
}

impl Speech {
    /// The contents of ja.tzf and vad.onnx.
    pub fn new(ja: &[u8], vad: &[u8], threads: usize) -> Result<Self, &'static str> {
        let mut models = Models::load(Files { asr: ja, vad })?;
        models.set_threads(threads);
        Ok(Speech { models, vad: Vad::from_onnx(vad)? })
    }

    /// Sound in, Japanese out.
    pub fn write(&self, pcm: &[f32]) -> String {
        let mut pcm = whole(pcm);
        // The last word gets lost if the sound stops right behind it.
        pcm.resize(pcm.len() + RATE * 2 / 5, 0.0);
        let Ok(mut t) = Transcription::new(&self.models, "ja", DEFAULT_BEAM) else { return String::new() };
        t.push(&pcm);
        t.finish();
        let words: Vec<String> = t.flatten().map(|w| w.text).collect();
        tidy(&words.join(" "))
    }

    /// Whether anybody speaks in a recording that a button started and stopped.
    pub fn speech_in(&self, pcm: &[f32]) -> bool {
        let mut d = Detector::default();
        whole(pcm).chunks_exact(FRAME).any(|f| {
            d.feed(&self.vad, f);
            d.speech
        })
    }

    pub fn vad(&self) -> &Vad {
        &self.vad
    }
}

/// Hands-free: cuts what the microphone hears into sentences.
pub struct Ear {
    detector: Detector,
    loudness: Loudness,
    /// What did not fill a frame yet.
    rest: Vec<f32>,
    /// The last second. The detector needs a moment to be sure that this is speech.
    before: Vec<f32>,
    take: Vec<f32>,
    pub hearing: bool,
    quiet: usize,
}

impl Default for Ear {
    fn default() -> Self {
        Ear { detector: Detector::default(), loudness: Loudness::new(), rest: vec![], before: vec![], take: vec![], hearing: false, quiet: QUIET }
    }
}

impl Ear {
    /// Gives the sentence when it is over.
    pub fn feed(&mut self, vad: &Vad, pcm: &[f32]) -> Option<Vec<f32>> {
        self.rest.extend_from_slice(pcm);
        while self.rest.len() >= FRAME {
            let frame: Vec<f32> = self.rest.drain(..FRAME).collect();
            let ended = self.detector.feed(vad, &self.loudness.up(&frame));
            self.quiet = if self.loudness.voice { 0 } else { (self.quiet + FRAME).min(QUIET) };
            if !self.hearing && self.quiet < QUIET && self.detector.speech {
                self.hearing = true;
                self.take = std::mem::take(&mut self.before);
            }
            let into = if self.hearing { &mut self.take } else { &mut self.before };
            into.extend_from_slice(&frame);
            if self.before.len() > RATE {
                self.before.drain(..FRAME);
            }
            if self.hearing && (ended || self.quiet >= QUIET || self.take.len() >= LONGEST) {
                let done = std::mem::take(&mut self.take);
                *self = Ear::default();
                return Some(done);
            }
        }
        None
    }
}

/// Japanese has no spaces between words, and its own full stops.
fn tidy(text: &str) -> String {
    let t: Vec<char> = text.trim().chars().collect();
    let wide = |i: usize| t.get(i).is_some_and(|c| *c > '\u{7f}');
    let mut out = String::new();
    for (i, &c) in t.iter().enumerate() {
        let after = i > 0 && wide(i - 1);
        match c {
            ' ' | '\u{3000}' if after || wide(i + 1) => {}
            // After a pause, the model sometimes ends a sentence twice.
            '.' | '。' | '．' if after && out.ends_with(['。', '？', '！', '、']) => {}
            '.' | '．' if after => out.push('。'),
            '?' if after => out.push('？'),
            '!' if after => out.push('！'),
            ',' if after => out.push('、'),
            _ => out.push(c),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tidies() {
        assert_eq!(tidy(" 今日は いい 天気 ですね.  "), "今日はいい天気ですね。");
        assert_eq!(tidy("風で舞い。.看板も。."), "風で舞い。看板も。");
        assert_eq!(tidy("駅はどこですか?"), "駅はどこですか？");
        assert_eq!(tidy("I like sushi."), "I like sushi.");
        assert_eq!(tidy("3.5キロ"), "3.5キロ");
        assert_eq!(tidy(""), "");
    }
}
