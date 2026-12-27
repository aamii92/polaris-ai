import { relayNomad } from "../../../lib/nomadProxy.mjs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
export async function POST(request) { return relayNomad(request); }
