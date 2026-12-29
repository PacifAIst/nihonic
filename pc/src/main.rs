// Nihonic. Copyright (C) 2026 Manuel Herrador Muñoz. SPDX-License-Identifier: AGPL-3.0-only

//! The offline package: opens the page of the website in the browser, hears and speaks for it, and passes its questions on to the AI
//! on this computer. Only this computer can reach it, and only its own page may ask it for anything.

mod check;
mod ear;

use ear::{speech_in, Ear, Speech};
use serde_json::{json, Value};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tiny_http::{Header, Method, Request, Response, Server};

/// Always the same, because the browser keeps the chats for this address.
const PORT: u16 = 47811;
const LONGEST: u64 = 40 << 20;

pub struct Pc {
    port: u16,
    data: PathBuf,
    speech: OnceLock<Option<Speech>>,
    ear: Mutex<Option<Ear>>,
    net: ureq::Agent,
}

type Reply = Response<std::io::Cursor<Vec<u8>>>;

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name, value).expect("a plain header")
}
fn reply(status: u16, kind: &str, body: impl Into<Vec<u8>>) -> Reply {
    Response::from_data(body.into()).with_status_code(status).with_header(header("Content-Type", kind))
}
fn answer(o: Value) -> Reply {
    reply(200, "application/json", o.to_string())
}
fn asked<'a>(r: &'a Request, name: &str) -> Option<&'a str> {
    r.headers().iter().find(|h| h.field.as_str().as_str().eq_ignore_ascii_case(name)).map(|h| h.value.as_str())
}
fn body(r: &mut Request) -> Vec<u8> {
    let mut b = Vec::new();
    let _ = r.as_reader().take(LONGEST).read_to_end(&mut b);
    b
}
fn sound(b: &[u8]) -> Vec<f32> {
    b.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).map(|v| if v.is_finite() { v } else { 0.0 }).collect()
}

impl Pc {
    pub fn new(data: PathBuf, port: u16) -> Arc<Self> {
        let net = ureq::Agent::config_builder().http_status_as_error(false).timeout_connect(Some(Duration::from_secs(5))).timeout_global(Some(Duration::from_secs(600))).build().into();
        let pc = Arc::new(Pc { port, data, speech: OnceLock::new(), ear: Mutex::new(None), net });
        // The page is there at once. The models need a few seconds.
        let other = pc.clone();
        std::thread::spawn(move || other.speech().is_some());
        pc
    }
    fn models(&self) -> PathBuf {
        self.data.join("models")
    }
    fn speech(&self) -> Option<&Speech> {
        self.speech.get_or_init(|| Speech::new(&self.models())).as_ref()
    }

    pub fn serve(self: &Arc<Self>, server: Arc<Server>) {
        let all: Vec<_> = (0..8)
            .map(|_| {
                let (pc, server) = (self.clone(), server.clone());
                std::thread::spawn(move || {
                    while let Ok(mut r) = server.recv() {
                        let a = pc.handle(&mut r);
                        let _ = r.respond(a);
                    }
                })
            })
            .collect();
        for t in all {
            let _ = t.join();
        }
    }

    fn handle(&self, r: &mut Request) -> Reply {
        // A foreign website could point its own name at this computer. Then the name gives it away.
        let host = asked(r, "Host").unwrap_or("");
        if host != format!("127.0.0.1:{}", self.port) && host != format!("localhost:{}", self.port) {
            return reply(403, "text/plain", "no");
        }
        let path = r.url().split('?').next().unwrap_or("/").to_string();
        let Some(what) = path.strip_prefix("/pc/") else { return self.file(r, &path) };
        // Other websites can send requests here, but not with a header of their own.
        if asked(r, "X-Nihonic").is_none() {
            return reply(403, "text/plain", "no");
        }
        if what == "to" {
            return self.pass_on(r);
        }
        let b = body(r);
        match what {
            "state" => answer(json!({ "nihonic": env!("CARGO_PKG_VERSION"), "voices": self.speech().map_or(0, |s| s.voices()) })),
            "fresh" => {
                let mut ear = self.ear.lock().unwrap_or_else(|e| e.into_inner());
                if ear.is_none() {
                    *ear = Ear::new(&self.models());
                }
                if let Some(e) = ear.as_mut() {
                    e.reset();
                }
                let ok = self.speech().is_some() && ear.is_some();
                reply(if ok { 200 } else { 500 }, "application/json", "{}")
            }
            "listen" => {
                let (done, hearing) = {
                    let mut ear = self.ear.lock().unwrap_or_else(|e| e.into_inner());
                    let Some(e) = ear.as_mut() else { return reply(409, "text/plain", "ask for a fresh ear first") };
                    (e.feed(&sound(&b)), e.hearing)
                };
                match (done, self.speech()) {
                    (Some(pcm), Some(s)) => answer(json!({ "hearing": false, "text": s.write(&pcm) })),
                    _ => answer(json!({ "hearing": hearing })),
                }
            }
            "hear" => {
                let pcm = sound(&b);
                match self.speech() {
                    Some(s) => answer(json!({ "text": if speech_in(&self.models(), &pcm) { s.write(&pcm) } else { String::new() } })),
                    None => reply(500, "text/plain", "no models"),
                }
            }
            "say" => {
                let o: Value = serde_json::from_slice(&b).unwrap_or_default();
                let voice = o["voice"].as_str().and_then(|v| v.parse().ok()).unwrap_or(0);
                match self.speech().and_then(|s| s.say(o["text"].as_str().unwrap_or(""), voice, o["rate"].as_f64().unwrap_or(1.0) as f32)) {
                    Some(wav) => reply(200, "audio/wav", wav),
                    None => reply(500, "text/plain", "no sound"),
                }
            }
            _ => reply(404, "text/plain", "what?"),
        }
    }

    /// To a server at home, such as LM Studio. From the page itself, that would need settings there (CORS).
    fn pass_on(&self, r: &mut Request) -> Reply {
        let to = asked(r, "X-To").unwrap_or("").to_string();
        if !to.starts_with("http://") {
            return reply(400, "text/plain", "only http://");
        }
        let mut q = ureq::http::Request::builder().method(if *r.method() == Method::Get { "GET" } else { "POST" }).uri(&to);
        for name in ["Content-Type", "Accept", "Authorization", "Mcp-Protocol-Version", "Mcp-Method", "Mcp-Name", "Mcp-Session-Id"] {
            if let Some(v) = asked(r, name) {
                q = q.header(name, v);
            }
        }
        let sent = if *r.method() == Method::Get { q.body(vec![]) } else { q.body(body(r)) };
        let got = sent.map_err(|e| e.to_string()).and_then(|q| self.net.run(q).map_err(|e| e.to_string()));
        match got {
            Ok(mut a) => {
                let of = |name: &str| a.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_string);
                let (kind, session) = (of("content-type").unwrap_or_default(), of("mcp-session-id"));
                let status = a.status().as_u16();
                let b = a.body_mut().with_config().limit(LONGEST).read_to_vec().unwrap_or_default();
                let out = reply(status, &kind, b);
                match session.and_then(|s| Header::from_bytes("Mcp-Session-Id", s).ok()) {
                    Some(h) => out.with_header(h),
                    None => out,
                }
            }
            Err(e) => reply(504, "text/plain", e).with_header(header("X-Nihonic", "unreachable")),
        }
    }

    fn file(&self, r: &Request, path: &str) -> Reply {
        let name = if path == "/" { "index.html" } else { &path[1..] };
        let tame = name.split('/').all(|p| !p.is_empty() && !p.starts_with('.') && !p.contains(['\\', ':', '%']));
        let found = (tame && matches!(r.method(), Method::Get | Method::Head)).then(|| std::fs::read(self.data.join("www").join(name)).ok()).flatten();
        let Some(b) = found else { return reply(404, "text/plain", "not here") };
        let kind = match Path::new(name).extension().and_then(|e| e.to_str()).unwrap_or("") {
            "html" => "text/html; charset=utf-8",
            "js" => "text/javascript; charset=utf-8",
            "css" => "text/css; charset=utf-8",
            "json" => "application/json",
            "svg" => "image/svg+xml",
            "png" => "image/png",
            "wasm" => "application/wasm",
            _ => "text/plain; charset=utf-8",
        };
        reply(200, kind, b)
            .with_header(header("Content-Security-Policy", "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self' https:; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"))
            .with_header(header("X-Content-Type-Options", "nosniff"))
            .with_header(header("Referrer-Policy", "no-referrer"))
            .with_header(header("Cross-Origin-Opener-Policy", "same-origin"))
            .with_header(header("Cache-Control", "no-cache"))
    }
}

/// Next to the program.
fn data() -> PathBuf {
    let here = std::env::current_exe().and_then(|p| p.canonicalize()).ok().and_then(|p| p.parent().map(Path::to_path_buf)).unwrap_or_default();
    std::env::var_os("NIHONIC_DATA").map_or_else(|| here.join("data"), PathBuf::from)
}

fn open(url: &str) {
    let (program, first): (&str, &[&str]) = if cfg!(windows) { ("rundll32", &["url.dll,FileProtocolHandler"]) } else if cfg!(target_os = "macos") { ("open", &[]) } else { ("xdg-open", &[]) };
    if std::process::Command::new(program).args(first).arg(url).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().is_err() {
        println!("Open this address in your browser: {url}");
    }
}

fn running(port: u16) -> bool {
    let net: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(20))).build().into();
    net.get(format!("http://127.0.0.1:{port}/pc/state")).header("X-Nihonic", "1").call().is_ok_and(|mut r| r.body_mut().read_to_string().is_ok_and(|s| s.contains("nihonic")))
}

fn main() {
    let data = data();
    if !data.join("www/index.html").is_file() {
        eprintln!("The folder \"data\" is missing. Please unpack the whole zip file, then start Nihonic from the unpacked folder.");
        std::thread::sleep(Duration::from_secs(15));
        std::process::exit(1);
    }
    if std::env::args().nth(1).as_deref() == Some("check") {
        std::process::exit(check::run(data));
    }
    for port in PORT..PORT + 5 {
        let url = format!("http://127.0.0.1:{port}/");
        match Server::http(("127.0.0.1", port)) {
            Ok(server) => {
                println!("\n  Nihonic is running: {url}\n\n  Leave this window open while you practise. Close it to stop Nihonic.\n");
                if port != PORT {
                    println!("  Another program uses the usual address, so your older chats don't show up this time.\n");
                }
                let pc = Pc::new(data, port);
                open(&url);
                pc.serve(Arc::new(server));
                return;
            }
            // Started a second time: just show it.
            Err(_) if running(port) => return open(&url),
            Err(_) => {}
        }
    }
    eprintln!("Nihonic could not start, because other programs use its addresses.");
    std::thread::sleep(Duration::from_secs(15));
    std::process::exit(1);
}
