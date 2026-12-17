import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import { request as httpRequest } from "node:http";
import type { ExperienceWebSource } from "../src/lib/experiences.ts";

export function publicAddress(address: string) {
  if (isIP(address) === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a > 0 &&
      a < 224 &&
      a !== 10 &&
      a !== 127 &&
      !(a === 169 && b === 254) &&
      !(a === 172 && b >= 16 && b <= 31) &&
      !(a === 192 && [0, 168].includes(b)) &&
      !(a === 100 && b >= 64 && b <= 127) &&
      !(a === 198 && [18, 19, 51].includes(b)) &&
      !(a === 203 && b === 0)
    );
  }
  return (
    isIP(address) === 6 &&
    /^[23]/.test(address) &&
    !/^2002:|^2001:(?:0:|db8:|10:|20:)/i.test(address)
  );
}
async function boundedLookup(host: string, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<{ address: string; family: number }[]>(
    (resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      lookup(host, { all: true })
        .then(resolve, reject)
        .finally(() => signal.removeEventListener("abort", abort));
    },
  );
}
export async function readPublicPage(
  raw: string,
  outer: AbortSignal,
  hops = 0,
): Promise<{ url: string; text: string }> {
  const url = new URL(raw);
  if (
    !["https:", "http:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    (url.port && !["80", "443"].includes(url.port)) ||
    hops > 3
  )
    throw new Error("拒绝非公开或异常网址");
  const signal = AbortSignal.any([outer, AbortSignal.timeout(10_000)]);
  const addresses = await boundedLookup(
    url.hostname.replace(/^\[|\]$/g, ""),
    signal,
  );
  signal.throwIfAborted();
  if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
    throw new Error("拒绝访问本机、内网或保留地址");
  const pinned = addresses[0]!;
  const response = await new Promise<{ redirect?: string; text?: string }>(
    (resolve, reject) => {
      const req = (url.protocol === "https:" ? httpsRequest : httpRequest)(
        url,
        {
          signal,
          headers: {
            "User-Agent": "Mozilla/5.0 LifeOS/1.0",
            Accept: "text/html,text/plain,application/xhtml+xml",
          },
          // Pin the validated IP: redirects revalidate, DNS rebinding cannot switch to private IP.
          lookup: (_host, options, callback) =>
            options.all
              ? callback(null, [pinned])
              : callback(null, pinned.address, pinned.family),
        },
        (res) => {
          if (
            res.statusCode &&
            res.statusCode >= 300 &&
            res.statusCode < 400 &&
            res.headers.location
          ) {
            res.destroy();
            resolve({ redirect: new URL(res.headers.location, url).href });
            return;
          }
          if (
            res.statusCode !== 200 ||
            !/text\/|application\/xhtml/.test(res.headers["content-type"] ?? "")
          ) {
            res.destroy();
            reject(new Error("网页不可读或不是文本页面"));
            return;
          }
          let count = 0;
          const chunks: Buffer[] = [];
          res.on("data", (chunk: Buffer) => {
            count += chunk.length;
            if (count > 2 * 1024 * 1024) {
              res.destroy(new Error("网页超过 2MB"));
              return;
            }
            chunks.push(chunk);
          });
          res.on("end", () =>
            resolve({ text: Buffer.concat(chunks).toString("utf8") }),
          );
          res.on("error", reject);
        },
      );
      req.on("error", reject);
      req.end();
    },
  );
  return response.redirect
    ? readPublicPage(response.redirect, signal, hops + 1)
    : { url: url.href, text: response.text! };
}
const plain = (html: string) =>
  html
    .replace(/<(script|style|nav|footer)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
export async function researchPublicTopic(topic: string, signal: AbortSignal) {
  const warnings: string[] = [];
  const sources: ExperienceWebSource[] = [];
  // Only user-authored public keywords, never automatically derived private context.
  if (
    !topic.trim() ||
    topic.length > 80 ||
    /@|https?:|\d{7,}|sk-|api[_ -]?key/i.test(topic)
  )
    throw new Error("请填写 80 字以内的公开主题，勿含邮箱、电话、姓名或密钥");
  try {
    const search = await readPublicPage(
      `https://cn.bing.com/search?q=${encodeURIComponent(topic)}`,
      signal,
    );
    let attempts = 0;
    for (const block of search.text.split(/<li class="b_algo"/).slice(1, 11)) {
      if (sources.length >= 3) break;
      const h2 = /<h2[^>]*>([\s\S]*?)<\/h2>/.exec(block.slice(0, 6000));
      const link =
        h2 && /<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(h2[1]);
      if (!link) continue;
      if (++attempts > 3) break;
      let url = link[1].replace(/&amp;/g, "&");
      const encoded = /[?&]u=a1([^&]+)/.exec(url);
      if (encoded) url = Buffer.from(encoded[1], "base64url").toString("utf8");
      const snippet = plain(
        /<p[^>]*>([\s\S]*?)<\/p>/.exec(block.slice(0, 6000))?.[1] ?? "",
      ).slice(0, 1500);
      try {
        const page = await readPublicPage(url, signal);
        sources.push({
          title: plain(link[2]),
          url: page.url,
          excerpt: plain(page.text).slice(0, 6000),
          mode: "page",
          fetchedAt: Date.now(),
        });
      } catch {
        if (signal.aborted) throw signal.reason;
        // An unvalidated private URL must never be surfaced as a clickable source.
        const parsed = new URL(url);
        const addresses = await boundedLookup(
          parsed.hostname,
          AbortSignal.any([signal, AbortSignal.timeout(3000)]),
        ).catch(() => []);
        if (
          ["https:", "http:"].includes(parsed.protocol) &&
          !parsed.username &&
          !parsed.password &&
          addresses.length &&
          addresses.every((a) => publicAddress(a.address))
        )
          sources.push({
            title: plain(link[2]),
            url,
            excerpt: snippet,
            mode: "snippet",
            fetchedAt: Date.now(),
          });
      }
    }
    if (!sources.length)
      warnings.push("未获得可核对的公开资料，本次仅分析素材；不会编造外部来源");
  } catch (e) {
    if (signal.aborted) throw e;
    warnings.push("公开资料检索失败，本次仍可完成素材分析");
  }
  return { sources, warnings };
}
