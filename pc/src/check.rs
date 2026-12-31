// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

//! "Nihonic check": does everything that the page does, without a browser. The build runs it on Windows, macOS and Linux.

use crate::Pc;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;
use tiny_http::{Response, Server};

fn slower(wav: &[u8]) -> Vec<f32> {
    let rate = u32::from_le_bytes([wav[24], wav[25], wav[26], wav[27]]) as f32;
    let pcm: Vec<f32> = wav[44..].chunks_exact(2).map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32768.0).collect();
    let step = rate / 16000.0;
    (0..(pcm.len() as f32 / step) as usize)
        .map(|i| {
            let part = &pcm[(i as f32 * step) as usize..(((i + 1) as f32 * step) as usize).min(pcm.len())];
            part.iter().sum::<f32>() / part.len().max(1) as f32
        })
        .collect()
}
fn bytes(pcm: &[f32]) -> Vec<u8> {
    pcm.iter().flat_map(|v| v.to_le_bytes()).collect()
}

pub fn run(data: PathBuf) -> i32 {
    let server = Server::http("127.0.0.1:0").expect("an address");
    let port = server.server_addr().to_ip().expect("an address").port();
    let pc = Pc::new(data, port);
    std::thread::spawn(move || pc.serve(Arc::new(server)));
    // An AI at home that repeats what it hears.
    let ai = Server::http("127.0.0.1:0").expect("an address");
    let ai_port = ai.server_addr().to_ip().expect("an address").port();
    std::thread::spawn(move || {
        for mut r in ai.incoming_requests() {
            let mut b = String::new();
            let _ = r.as_reader().read_to_string(&mut b);
            let key = r.headers().iter().find(|h| h.field.equiv("Authorization")).map(|h| h.value.to_string()).unwrap_or_default();
            let _ = r.respond(Response::from_string(format!("{key} {b}")).with_status_code(201));
        }
    });

    let net: ureq::Agent = ureq::Agent::config_builder().http_status_as_error(false).build().into();
    let at = |p: &str| format!("http://127.0.0.1:{port}{p}");
    let post = |what: &str, b: &[u8]| -> (u16, Vec<u8>) {
        let mut r = net.post(at(&format!("/pc/{what}"))).header("X-Nihonic", "1").send(b).expect("an answer");
        (r.status().as_u16(), r.body_mut().with_config().limit(50 << 20).read_to_vec().expect("a body"))
    };
    let text = |b: &[u8]| serde_json::from_slice::<Value>(b).unwrap_or_default()["text"].as_str().map(str::to_string);
    let mut bad = 0;
    let mut ok = |good: bool, what: &str| {
        println!("{} {what}", if good { "ok  " } else { "FAIL" });
        bad += i32::from(!good);
    };

    let mut page = net.get(at("/")).call().expect("the page");
    ok(page.status() == 200 && page.body_mut().read_to_string().unwrap_or_default().contains("Nihonic"), "the page");
    ok(net.get(at("/dict/meta.json")).call().is_ok_and(|r| r.status() == 200), "the dictionary");
    ok(net.get(at("/../Cargo.toml")).call().is_ok_and(|r| r.status() == 404), "nothing but the page's own files");
    ok(net.post(at("/pc/state")).send_empty().is_ok_and(|r| r.status() == 403), "other websites can't use it");
    ok(net.get(at("/")).header("Host", "evil.test").call().is_ok_and(|r| r.status() == 403), "nor through a name of their own");

    let began = Instant::now();
    let (status, _) = post("fresh", b"");
    ok(status == 200, &format!("the models load, {:.1} s", began.elapsed().as_secs_f32()));
    // The voice never says a sentence twice in the same way, and now and then it swallows a syllable. Then it says it again.
    let (mut said, mut heard) = (vec![], String::new());
    for turn in 1..=4 {
        let began = Instant::now();
        let (_, wav) = post("say", json!({ "text": "週末に友達と映画を見ました。", "voice": "0", "rate": 0.9 }).to_string().as_bytes());
        let spoke = began.elapsed().as_secs_f32();
        said = slower(&wav);
        let began = Instant::now();
        heard = text(&post("hear", &bytes(&said)).1).unwrap_or_default();
        println!("     {turn}: spoke in {spoke:.1} s, understood in {:.1} s: {heard}", began.elapsed().as_secs_f32());
        if heard.contains("映画") && heard.contains("見ました") {
            break;
        }
    }
    ok(said.len() > 16000, "speaks");
    ok(heard.contains("映画") && heard.contains("見ました"), "understands");
    ok(text(&post("hear", &bytes(&vec![0.0; 32000])).1).as_deref() == Some(""), "makes nothing up in silence");

    // Hands-free: a second of a quiet room, the sentence, and the room again.
    let room = |n: usize| (0..n).map(|i| ((i * 7919) % 200) as f32 / 1e6 - 1e-4).collect::<Vec<f32>>();
    let all = [room(16000), said, room(40000)].concat();
    let (mut hearing, mut free) = (false, None);
    for c in all.chunks(1536) {
        let (_, b) = post("listen", &bytes(c));
        hearing |= serde_json::from_slice::<Value>(&b).unwrap_or_default()["hearing"] == true;
        free = free.or(text(&b));
    }
    let free = free.unwrap_or_default();
    ok(hearing && free.contains("映画"), &format!("hands-free: {free}"));

    let to = |url: &str| net.post(at("/pc/to")).header("X-Nihonic", "1").header("X-To", url).header("Authorization", "Bearer x").send("{}");
    ok(to(&format!("http://127.0.0.1:{ai_port}/v1/chat/completions")).is_ok_and(|mut r| r.status() == 201 && r.body_mut().read_to_string().is_ok_and(|s| s == "Bearer x {}")), "talks to an AI on this computer");
    ok(to("http://127.0.0.1:9/").is_ok_and(|r| r.status() == 504), "says when there is none");
    ok(to("file:///etc/passwd").is_ok_and(|r| r.status() == 400), "and opens nothing else");
    println!("{}", if bad == 0 { "Everything works." } else { "Not everything works." });
    bad
}
