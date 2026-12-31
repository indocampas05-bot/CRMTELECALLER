const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('fs');
const url='data:text/javascript;base64,'+readFileSync(require('path').join(__dirname,'../src/services/websocketUrl.js')).toString('base64');
test('production /ws resolves to API domain, never the Vercel SPA',async()=>{
 const {resolveSockJsUrl}=await import(url);
 assert.equal(resolveSockJsUrl({wsBase:'/ws',apiBase:'https://api.indocrm.tech/api/',pageOrigin:'https://telecaller.indocrm.tech'}),'https://api.indocrm.tech/ws');
});
test('WSS is converted to SockJS HTTPS',async()=>{
 const {resolveSockJsUrl}=await import(url);
 assert.equal(resolveSockJsUrl({wsBase:'wss://api.indocrm.tech/ws',pageOrigin:'https://telecaller.indocrm.tech'}),'https://api.indocrm.tech/ws');
});
test('absolute API URL default and local overrides work',async()=>{
 const {resolveSockJsUrl}=await import(url);
 assert.equal(resolveSockJsUrl({pageOrigin:'https://telecaller.indocrm.tech'}),'https://api.indocrm.tech/ws');
 assert.equal(resolveSockJsUrl({apiBase:'/api',pageOrigin:'http://localhost:5174'}),'http://localhost:5174/ws');
});
test('HTTPS page refuses insecure endpoint',async()=>{
 const {resolveSockJsUrl}=await import(url);
 assert.throws(()=>resolveSockJsUrl({wsBase:'ws://example.test/ws',pageOrigin:'https://telecaller.indocrm.tech'}),/HTTPS/);
});
