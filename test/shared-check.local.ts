// Local check of the shared browser context (not part of the suite).
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Browsers } from "../src/server/browser.ts";

const server = createServer((req, res) => {
    if (req.url === "/set") {
        res.setHeader("Set-Cookie", "who=agent; Max-Age=86400; Path=/");
    }

    res.setHeader("content-type", "text/html");
    res.end(
        `<p id=c>${req.headers.cookie ?? "none"}</p><a id=pop href="/popped" target="_blank" rel="noopener">pop</a><a id=pop2 href="/popped2" target="_blank">pop2</a>`,
    );
});

await new Promise<void>((r) => server.listen(8765, "127.0.0.1", r));
const B = "http://127.0.0.1:8765";
const dataDir = mkdtempSync(join(tmpdir(), "sharedcheck-"));
const vp = { width: 800, height: 600, scale: 1, mobile: false };
const log: string[] = [];

const ok = (name: string, pass: boolean, detail = "") => {
    const l = `${pass ? "PASS" : "FAIL"} ${name} ${detail}`;

    log.push(l);
    console.log(l);
};

const cookie = async (p: { evaluate(s: string): Promise<string> }) =>
    (await p.evaluate("document.getElementById('c').textContent")).replace(/^"|"$/g, "");

let browsers = new Browsers({ dataDir, shared: true });
const one = await browsers.open(1, { viewport: vp });
const two = await browsers.open(2, { viewport: vp });

ok("same context", one.contextId === two.contextId && one.contextId !== "", one.contextId);
await one.navigate(`${B}/set`);
await two.navigate(`${B}/read`);
ok("cookie shared across sessions", (await cookie(two)) === "who=agent", await cookie(two));
await new Promise((r) => setTimeout(r, 6500));
ok(
    "pages survive each other (popup timer)",
    !one.closed && !two.closed && browsers.page(2) !== undefined,
);
await one.click({ selector: "#pop" });
await new Promise((r) => setTimeout(r, 2500));
ok(
    "noopener popup opens in session 1",
    one.state(true).url.endsWith("/popped"),
    one.state(true).url,
);
ok("session 2 unaffected", two.state(true).url.endsWith("/read"), two.state(true).url);
await one.navigate(`${B}/read`);
await one.click({ selector: "#pop2" });
await new Promise((r) => setTimeout(r, 2500));
ok(
    "opener popup opens in session 1",
    one.state(true).url.endsWith("/popped2"),
    one.state(true).url,
);
ok("session 2 still unaffected", two.state(true).url.endsWith("/read"), two.state(true).url);
await browsers.close(1);
await two.navigate(`${B}/read2`);
ok("closing session 1 leaves session 2 working", (await cookie(two)) === "who=agent");
await new Promise((r) => setTimeout(r, 1500));
await browsers.closeAll({ final: true });
browsers = new Browsers({ dataDir, shared: true });
const three = await browsers.open(3, { viewport: vp });

await three.navigate(`${B}/read`);
ok("cookie kept after browser restart", (await cookie(three)) === "who=agent", await cookie(three));
const hints = (
    await three.evaluate(
        "return (await navigator.userAgentData.getHighEntropyValues(['platformVersion'])).platformVersion",
    )
).replace(/^"|"$/g, "");

ok("macOS version in client hints", /^\d+\.\d+\.\d+$/.test(hints), hints);
await browsers.closeAll({ final: true });

const priv = new Browsers({ dataDir: mkdtempSync(join(tmpdir(), "privcheck-")), shared: false });
const p1 = await priv.open(1, { viewport: vp });
const p2 = await priv.open(2, { viewport: vp });

await p1.navigate(`${B}/set`);
await p2.navigate(`${B}/read`);
ok("private mode still isolates", (await cookie(p2)) === "none", await cookie(p2));
await priv.closeAll({ final: true });

console.log(log.join("\n"));
server.close();
rmSync(dataDir, { recursive: true, force: true });
process.exit(0);
