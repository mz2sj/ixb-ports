import http from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import ipaddr from 'ipaddr.js';

export class SubscriptionError extends Error {}

export function publicAddress(address) {
  const ip = ipaddr.parse(address);
  if (ip.range() !== 'unicast') return false;
  if (ip.kind() === 'ipv4') return true;
  return ip.match(ipaddr.parse('2000::'), 3) && !ip.match(ipaddr.parse('2001::'), 23)
    && !ip.match(ipaddr.parse('3fff::'), 20);
}

async function download(url, signal, redirects = 0) {
  const secure = url.protocol === 'https:';
  if ((!secure && url.protocol !== 'http:') || url.username || url.password) {
    throw new SubscriptionError('请使用不含用户名和密码的 HTTP 或 HTTPS 订阅地址');
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = await lookup(host, {all:true});
  if (!addresses.length || !addresses.every(a => publicAddress(a.address))) {
    throw new SubscriptionError('订阅仅允许访问公网地址');
  }
  // Connect only to a checked address, preserving the hostname for TLS and Host.
  const pinned = addresses.find(a => a.family === 4) || addresses[0];
  const response = await new Promise((resolve, reject) => {
    (secure ? https : http).get(url, {
      agent:false, signal, family:pinned.family, autoSelectFamily:false,
      lookup: (_host, _options, cb) => cb(null, pinned.address, pinned.family),
      headers: {'User-Agent':'clash-meta/1.19.33', Accept:'text/yaml,application/yaml,text/plain,*/*'},
    }, resolve).once('error', reject);
  });
  const status = response.statusCode;
  if ([301,302,303,307,308].includes(status) && response.headers.location) {
    response.destroy();
    const next = new URL(response.headers.location, url);
    if (redirects >= 5 || (secure && next.protocol !== 'https:')) {
      throw new SubscriptionError('订阅重定向次数过多或发生 HTTPS 降级');
    }
    return download(next, signal, redirects + 1);
  }
  if (status < 200 || status >= 300) {
    response.destroy();
    throw new SubscriptionError('订阅下载失败，HTTP ' + status);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > 5_000_000) throw new SubscriptionError('订阅内容过大');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function fetchSubscription(raw) {
  try {
    return await download(new URL(raw), AbortSignal.timeout(25000));
  } catch (error) {
    if (error instanceof SubscriptionError) throw error;
    throw new SubscriptionError('订阅下载失败，请检查地址、网络和证书');
  }
}
