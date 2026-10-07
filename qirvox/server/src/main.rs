//! qirvox-server <index.qvx> [--port 7700]
//!
//! Qirvox over HTTP/1.1, loopback only: GET /search?q=...&limit=12 answers
//! {"hits":[{"id":"...","score":0.98}],"total":n}. An adapter like the
//! Node-API one, over the same Engine; built to measure what a separate
//! process costs (docs/qirvox/integration.md), and the starting point if
//! Qirvox later runs as its own service. No writes over HTTP yet.
//!
//! Plain sockets: a thread per connection, keep-alive, Nagle off. Enough for
//! a loopback client with a connection pool; not a public web server.

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::Path;
use std::sync::Arc;

use qirvox::{Engine, SearchOptions};

fn query_value(query: &str, key: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k == key).then(|| decode(v))
    })
}

fn decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => out.push(b' '),
            b'%' if i + 2 < bytes.len() => {
                let hex = std::str::from_utf8(&bytes[i + 1..i + 3])
                    .ok()
                    .and_then(|h| u8::from_str_radix(h, 16).ok());
                match hex {
                    Some(b) => {
                        out.push(b);
                        i += 2;
                    }
                    None => out.push(b'%'),
                }
            }
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn respond(stream: &mut TcpStream, status: &str, body: &str) -> std::io::Result<()> {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: keep-alive\r\n\r\n",
        body.len()
    );
    stream.write_all(head.as_bytes())?;
    stream.write_all(body.as_bytes())
}

fn serve(engine: &Engine, stream: TcpStream) -> std::io::Result<()> {
    stream.set_nodelay(true)?;
    let mut writer = stream.try_clone()?;
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            return Ok(());
        }
        let target = line.split_whitespace().nth(1).unwrap_or("/").to_string();
        // Headers are read and ignored; requests carry no body.
        loop {
            let mut header = String::new();
            if reader.read_line(&mut header)? == 0 {
                return Ok(());
            }
            if header == "\r\n" || header == "\n" {
                break;
            }
        }
        let (route, query) = target.split_once('?').unwrap_or((&target, ""));
        if route != "/search" {
            respond(&mut writer, "404 Not Found", "{}")?;
            continue;
        }
        let options = SearchOptions {
            limit: query_value(query, "limit")
                .and_then(|l| l.parse().ok())
                .unwrap_or(12)
                .clamp(1, 100),
            ..SearchOptions::default()
        };
        let result = engine.search(&query_value(query, "q").unwrap_or_default(), &options);
        let body = serde_json::json!({
            "hits": result.hits.iter().map(|h| serde_json::json!({"id": h.id, "score": h.score})).collect::<Vec<_>>(),
            "total": result.total,
        });
        respond(&mut writer, "200 OK", &body.to_string())?;
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let flag = |name: &str| {
        args.iter()
            .position(|a| a == name)
            .and_then(|i| args.get(i + 1))
            .cloned()
    };
    let path = args
        .first()
        .expect("usage: qirvox-server <index.qvx> [--port 7700]");
    let port: u16 = flag("--port").map_or(7700, |p| p.parse().expect("port"));
    let engine = Arc::new(Engine::open(Path::new(path)).expect("open index"));
    let listener = TcpListener::bind(("127.0.0.1", port)).expect("listen");
    eprintln!(
        "qirvox-server: {} documents on 127.0.0.1:{port}",
        engine.stats().documents
    );
    for stream in listener.incoming().flatten() {
        let engine = engine.clone();
        std::thread::spawn(move || {
            let _ = serve(&engine, stream);
        });
    }
}
