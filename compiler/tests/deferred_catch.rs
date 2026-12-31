use reactivescript::app::{app_with, target};

#[test]
fn deferred_await_catches_rejection_on_the_deferred_memo() {
    let entry = "/app/main.rx";
    let source = r#"export default component App() {
        source p: Promise<number> | null := null
        deferred x = await p catch => 0
        <p>{x}</p>
    }"#;
    for name in ["dom", "ssr", "universal"] {
        let out = app_with(entry, target(name), "@solidjs/web", false, false, &|path| {
            (path == entry).then(|| source.to_string())
        });
        let code = out["modules"][entry]["code"].as_str().unwrap_or_default();
        assert!(code.contains("__rt.deferred(") && code.contains("__rt.settle("), "{name}: {out}");
    }
}
