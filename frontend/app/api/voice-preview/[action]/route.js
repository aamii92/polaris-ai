import { relayVoice } from "../../../../lib/voiceProxy.mjs";

export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(request, { params }) {
  const { action } = await params;
  return relayVoice(request, action);
}
