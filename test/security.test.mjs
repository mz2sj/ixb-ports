import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('management access, redaction and rejected subscription changes', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ixb-admin-'));
  const settings = path.join(dir, 'settings.json');
  const saved = JSON.stringify({url:'https://example.org/private-value'});
  fs.writeFileSync(settings, saved);
  fs.writeFileSync(path.join(dir, 'mihomo.log'), '');
  const child = spawn(process.execPath, ['server.mjs'], {
    env: {...process.env, IXB_DATA:dir, IXB_PORT:'0'}, stdio:['ignore','pipe','inherit'],
  });
  t.after(async () => {
    if (child.exitCode === null) { const done = once(child,'exit'); child.kill(); await done; }
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const [output] = await once(child.stdout,'data');
  const origin = output.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  assert.ok(fs.existsSync(path.join(dir,'admin.key')));
  const key = fs.readFileSync(path.join(dir,'admin.key'),'utf8').trim();
  const headers = {Authorization:'Basic '+Buffer.from('admin:'+key).toString('base64')};
  const state = origin + '/api/state';
  assert.equal((await fetch(state)).status,401);
  const response = await fetch(state,{headers});
  assert.equal(response.status,200);
  const body = await response.text();
  assert.ok(JSON.parse(body).hasSubscription);
  assert.ok(!body.includes('private-value'));
  const post = (url, source=origin) => fetch(origin+'/api/subscribe',{
    method:'POST', headers:{...headers,Origin:source,'Content-Type':'application/json','X-IXB-Request':'1'},
    body:JSON.stringify({url}),
  });
  assert.equal((await post('invalid','https://example.org')).status,403);
  assert.equal((await fetch(origin+'/api/refresh',{method:'POST',headers})).status,403);
  for (const host of ['127.1','[::1]','[::ffff:127.0.0.1]','169.254.169.254','10.0.0.1','localhost']) {
    const result = await post('http://'+host+'/private-value');
    assert.equal(result.status,400);
    assert.match(await result.text(),/公网/);
  }
  assert.equal(fs.readFileSync(settings,'utf8'),saved);
  assert.equal(fs.statSync(dir).mode & 0o777,0o700);
  assert.equal(fs.statSync(path.join(dir,'mihomo.log')).mode & 0o777,0o600);
});

test('subscription destinations must be globally routable', async () => {
  const {publicAddress} = await import('../subscription.mjs');
  for (const address of ['::1','::ffff:127.0.0.1','fc00::1','fe80::1','2001:db8::1','100.64.0.1','198.18.0.1','192.168.1.1','0.0.0.0']) {
    assert.equal(publicAddress(address),false,address);
  }
  assert.ok(publicAddress('1.1.1.1'));
  assert.ok(publicAddress('2606:4700:4700::1111'));
});
