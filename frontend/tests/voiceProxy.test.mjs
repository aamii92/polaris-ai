import { test } from "node:test";
import assert from "node:assert/strict";
import { relayVoice } from "../lib/voiceProxy.mjs";
const env = { VERCEL_ENV: "preview", NEXT_PUBLIC_VOICE_API_URL: "https://backend-preview.vercel.app", VOICE_BACKEND_BYPASS_SECRET: "fake-secret" };
const req = (body="{}", headers={}) => new Request("https://frontend-preview.vercel.app/api/voice-preview/speak", {
  method: "POST", body, headers: {"Content-Type":"application/json", ...headers}
});
test("server sends secret only to configured backend in header, forwards exact body", async () => {
  let count = 0;
  const r = await relayVoice(req('{"text":"Сайн байна уу"}'), "speak", env, async (url, options) => {
    count++;
    assert.equal(url.href, "https://backend-preview.vercel.app/api/voice/speak");
    assert.equal(options.headers["x-vercel-protection-bypass"],"fake-secret");
    assert.equal(options.redirect,"manual");
    assert.equal(new TextDecoder().decode(options.body),'{"text":"Сайн байна уу"}');
    return new Response("wav", {headers: {"Content-Type":"audio/wav", "set-cookie":"private"}});
  });
  assert.equal(count,1); assert.equal(r.status,200); assert.equal(await r.text(),"wav");
  assert.equal(r.headers.get("set-cookie"),null); assert.equal(r.headers.get("cache-control"),"no-store");
});
test("transcription result is forwarded as JSON", async () => {
  const r = await relayVoice(req("audio",{"Content-Type":"audio/wav"}), "transcribe", env, async () => Response.json({text:"Тариат сум"}));
  assert.deepEqual(await r.json(),{text:"Тариат сум"});
});
test("invalid scope/config/cross-site/size never reaches provider", async () => {
  const never = () => assert.fail("backend called");
  for (const [request,action,settings,status] of [
    [req(),"unknown",env,404], [req(),"speak",{...env,VERCEL_ENV:"production"},404],
    [req(),"speak",{...env,VOICE_BACKEND_BYPASS_SECRET:""},503],
    [req(),"speak",{...env,NEXT_PUBLIC_VOICE_API_URL:"https://attacker.example"},503],
    [req("{}",{"sec-fetch-site":"cross-site"}),"speak",env,403],
    [req("a".repeat(12001)),"speak",env,413],
  ]) assert.equal((await relayVoice(request, action, settings, never)).status,status);
});
test("protected redirect becomes clear error; no secret leak", async () => {
  const r=await relayVoice(req(),"speak",env,async()=>Response.redirect("https://vercel.com/login",302));
  assert.equal(r.status,502); assert.match((await r.json()).detail,/хамгаалалтын түлхүүр/);
});
test("backend friendly error passes through", async () => {
  const r=await relayVoice(req(),"speak",env,async()=>Response.json({detail:"Квот дууссан"},{status:429}));
  assert.equal(r.status,429); assert.equal((await r.json()).detail,"Квот дууссан");
});
